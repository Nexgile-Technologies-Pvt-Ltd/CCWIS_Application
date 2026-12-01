import { randomUUID } from 'node:crypto';
import { ForbiddenError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { icpcIncoming } from '@ccwis/db';
import { planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { listableCases, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { ICPC_EVENTS, ICPC_INCOMING_RECORD } from '../icpc.api.js';
import { IcpcCourtesy } from './icpc-courtesy.js';

const WORKFLOW = 'icpc.incoming';
const TIMER = 'icpc-home-study-due';

type Row = typeof icpcIncoming.$inferSelect;

export interface IncomingInput {
  readonly sendingState: string;
  readonly sendingReference?: string | undefined;
  readonly receivedOn: string;
  readonly placementType: string;
  readonly resourceName: string;
  readonly resourceAddress?: string | undefined;
  readonly children: readonly { givenName: string; familyName: string; birthDate?: string | undefined }[];
}

const bad = (field: string, message: string) =>
  new ValidationError(message, [{ field, code: 'INVALID', message }]);

/**
 * Incoming ICPC requests (Minnesota RFP flow `mn-wf-icpc-incoming`; increment 50). The state
 * compact administrator registers another state's request, split into one record per child
 * (FR8.102), and assigns a local worker, which starts the home study timeline
 * (`icpc.timeframes`). The worker records the home study and a recommendation; the administrator
 * records the decision sent back (published as `icpc.IncomingDecision.Sent` for the NEICE
 * adapter); while the child is placed here, the worker records supervision reports.
 */
@Injectable()
export class IcpcIncoming {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(TIMERS) private readonly timers: Timers,
    private readonly courtesy: IcpcCourtesy,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
  ) {}

  /** The supervisors the administrator can give a courtesy-supervision case (increment 62). */
  supervisors(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => ({
      courtesyCase: await this.courtesy.enabled(tx),
      supervisors: (await this.courtesy.supervisors(tx)).map((u) => ({ id: u.id, name: u.displayName })),
    }));
  }

  /** The administrator sees every incoming request; a local worker sees those assigned to them. */
  list(actor: ActorContext, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db.select().from(icpcIncoming).orderBy(desc(icpcIncoming.receivedOn)).limit(300);
      const admin = caps.includes('icpc.request.approve');
      const mine = admin ? rows : rows.filter((r) => r.assignedTo === actor.userId);
      // Increment 139: a request with a courtesy-supervision case shows only when that case is
      // listable (sealed, restricted, the administrator's or the worker's data scope).
      const key = admin ? 'icpc.request.approve' : 'icpc.request.read';
      const cases = await listableCases(
        this.cases,
        tx,
        caps,
        [key],
        mine.map((r) => r.serviceCaseId),
      );
      const visible = mine.filter((r) => !r.serviceCaseId || cases.has(r.serviceCaseId));
      const names = await this.users.names(tx, [
        ...new Set(visible.flatMap((r) => (r.assignedTo ? [r.assignedTo] : []))),
      ]);
      return visible.map((r) => ({
        ...r,
        assignedName: r.assignedTo ? (names[r.assignedTo] ?? null) : null,
        caseNumber: r.serviceCaseId ? (cases.get(r.serviceCaseId)?.caseNumber ?? null) : null,
      }));
    });
  }

  register(actor: ActorContext, input: IncomingInput) {
    return this.uow.run(actor, async (tx) => {
      await assertCodes(tx, this.codes, [
        { field: 'sendingState', table: 'us-state', value: input.sendingState },
        { field: 'placementType', table: 'icpc-placement-type', value: input.placementType },
      ]);
      if (input.receivedOn > (await this.today(tx)))
        throw bad('receivedOn', 'The received date cannot be in the future.');
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const batchId = randomUUID();
      const created: Row[] = [];
      for (const child of input.children) {
        const [row] = await tx.db
          .insert(icpcIncoming)
          .values({
            agencyId: actor.agencyId,
            batchId,
            requestNumber: await this.numbering.next(tx, 'icpc'),
            sendingState: input.sendingState,
            sendingReference: input.sendingReference?.trim() || null,
            receivedOn: input.receivedOn,
            childGivenName: child.givenName.trim(),
            childFamilyName: child.familyName.trim(),
            childBirthDate: child.birthDate ?? null,
            placementType: input.placementType,
            resourceName: input.resourceName.trim(),
            resourceAddress: input.resourceAddress?.trim() || null,
            status: definition.initial,
            workflowVersion: version,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();
        created.push(row!);
      }
      await tx.audit({
        action: 'icpc.incoming-registered',
        entityType: ICPC_INCOMING_RECORD,
        entityId: batchId,
        after: { numbers: created.map((r) => r.requestNumber), sendingState: input.sendingState },
      });
      return created;
    });
  }

  /** Assigns (or reassigns) the local worker; the first assignment starts the home study timeline. */
  assign(actor: ActorContext, id: string, workerId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const next = await this.plan(tx, row, 'assign', actor, caps);
      const eligible = await this.users.withCapability(tx, 'icpc.request.use');
      if (!eligible.some((u) => u.id === workerId))
        throw bad('workerId', 'Choose a worker who works ICPC requests.');
      await this.save(tx, row, { status: next, assignedTo: workerId });
      if (row.assignedTo) await this.timers.reassign(tx, row.id, workerId);
      else {
        const days = Number(
          (await this.defs.decide(tx, 'icpc.timeframes', { setting: 'home-study-days' })).outputs[0]?.[
            'days'
          ] ?? 60,
        );
        await this.timers.start(tx, {
          recordType: ICPC_INCOMING_RECORD,
          recordId: row.id,
          key: TIMER,
          label: `ICPC home study due · ${row.requestNumber}`,
          dueAt: addHours(tx.now, days * 24),
          ownerUserId: workerId,
          ruleRef: 'icpc.timeframes#home-study',
        });
      }
      await tx.audit({
        action: 'icpc.incoming-assigned',
        entityType: ICPC_INCOMING_RECORD,
        entityId: id,
        after: { workerId },
      });
      return this.load(tx, id);
    });
  }

  homeStudy(
    actor: ActorContext,
    id: string,
    input: { completedOn: string; recommendation: 'approve' | 'deny'; note: string },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.assigned(tx, actor, id);
      const next = await this.plan(tx, row, 'record-home-study', actor, caps);
      if (input.completedOn > (await this.today(tx)))
        throw bad('completedOn', 'The home study date cannot be in the future.');
      await this.save(tx, row, {
        status: next,
        homeStudyOn: input.completedOn,
        recommendation: input.recommendation,
        recommendationNote: input.note.trim(),
      });
      await this.timers.satisfy(tx, row.id, TIMER);
      await tx.audit({
        action: 'icpc.home-study-recorded',
        entityType: ICPC_INCOMING_RECORD,
        entityId: id,
        after: input,
      });
      return this.load(tx, id);
    });
  }

  /** The decision on the placement, sent back to the sending state. */
  decide(
    actor: ActorContext,
    id: string,
    input: {
      outcome: 'approve' | 'deny';
      decisionOn: string;
      note: string;
      supervisorId?: string | undefined;
    },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const next = await this.plan(tx, row, input.outcome, actor, caps);
      if (row.homeStudyOn && input.decisionOn < row.homeStudyOn)
        throw bad('decisionOn', 'The decision cannot be before the home study.');
      await this.save(tx, row, {
        status: next,
        decisionOn: input.decisionOn,
        decisionNote: input.note.trim(),
      });
      if (next === 'approved') {
        // Increment 62 (Q50): the courtesy-supervision case and the supervision report schedule.
        const approved = await this.load(tx, id);
        await this.courtesy.open(tx, approved, input.supervisorId);
        await this.courtesy.scheduleReport(tx, approved);
      }
      await tx.publish({
        name: ICPC_EVENTS.incomingDecisionSent,
        aggregateId: row.id,
        payload: { requestNumber: row.requestNumber, sendingState: row.sendingState, outcome: input.outcome },
      });
      await tx.audit({
        action: `icpc.incoming-${next}`,
        entityType: ICPC_INCOMING_RECORD,
        entityId: id,
        after: input,
      });
      return this.load(tx, id);
    });
  }

  supervision(actor: ActorContext, id: string, input: { on: string; note: string }) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.assigned(tx, actor, id);
      if (row.status !== 'approved')
        throw bad('on', 'Supervision is recorded once the placement is approved.');
      if (input.on > (await this.today(tx))) throw bad('on', 'The report date cannot be in the future.');
      const reports = [
        ...((row.supervisionReports as unknown[] | null) ?? []),
        { ...input, by: actor.userId },
      ];
      await this.save(tx, row, { supervisionReports: reports });
      await this.courtesy.scheduleReport(tx, row);
      await tx.audit({
        action: 'icpc.supervision-recorded',
        entityType: ICPC_INCOMING_RECORD,
        entityId: id,
        after: input,
      });
      return this.load(tx, id);
    });
  }

  close(actor: ActorContext, id: string, reason: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      if (!caps.includes('icpc.request.approve') && row.assignedTo !== actor.userId)
        throw new ForbiddenError('This request is not assigned to you.');
      const next = await this.plan(tx, row, 'close', actor, caps);
      await this.save(tx, row, { status: next, closedOn: await this.today(tx), closeReason: reason.trim() });
      await this.timers.cancelAll(tx, row.id);
      await this.courtesy.close(tx, row, reason.trim(), { userId: actor.userId, roles: caps });
      await tx.audit({
        action: 'icpc.incoming-closed',
        entityType: ICPC_INCOMING_RECORD,
        entityId: id,
        after: { reason },
      });
      return this.load(tx, id);
    });
  }

  private async plan(tx: Tx, row: Row, action: string, actor: ActorContext, caps: readonly string[]) {
    const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
    return planTransition(definition, row.status, action, { userId: actor.userId, roles: caps }).to;
  }

  private async assigned(tx: Tx, actor: ActorContext, id: string): Promise<Row> {
    const row = await this.load(tx, id);
    if (row.assignedTo !== actor.userId) throw new ForbiddenError('This request is not assigned to you.');
    return row;
  }

  private async today(tx: Tx): Promise<string> {
    return new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(tx.now);
  }

  private async load(tx: Tx, id: string): Promise<Row> {
    const [row] = await tx.db.select().from(icpcIncoming).where(eq(icpcIncoming.id, id));
    if (!row) throw new NotFoundError('Incoming ICPC request not found');
    return row;
  }

  private async save(tx: Tx, row: Row, changes: Partial<Row>) {
    await tx.db
      .update(icpcIncoming)
      .set({ ...changes, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(icpcIncoming.id, row.id));
  }
}
