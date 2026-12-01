import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { icwaDetermination, icwaInquiry, tribalAffiliation } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { ICWA_RECORD, ICWA_WORKFLOW } from '../icwa.api.js';
import { IcwaAccess } from './icwa-access.js';
import { determinations, fieldError, reasonToKnow } from './icwa.store.js';

type DeterminationRow = typeof icwaDetermination.$inferSelect;

/**
 * ICWA (25 CFR 23; MN RFP FR5; increment 16): inquiry, affiliation, determination with supervisor
 * confirmation, notices to tribes, the BIA and parents, and the notice gate on court hearings.
 */
@Injectable()
export class IcwaService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: IcwaAccess,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['icwa.determination'],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  inquiry(
    actor: ActorContext,
    childId: string,
    input: {
      caseId?: string | undefined;
      askedOn: string;
      respondent: string;
      respondentName?: string | undefined;
      response: string;
      tribesNamed?: string[] | undefined;
      note?: string | undefined;
    },
  ) {
    return this.uow.run(actor, async (tx) => {
      await this.child(tx, childId, input.caseId);
      await assertCodes(tx, this.codes, [
        { field: 'respondent', table: 'icwa-respondent', value: input.respondent },
        { field: 'response', table: 'icwa-response', value: input.response },
        { field: 'tribesNamed', table: 'tribe', value: input.tribesNamed ?? [] },
      ]);
      await this.notFuture(tx, 'askedOn', input.askedOn);
      const [row] = await tx.db
        .insert(icwaInquiry)
        .values({
          ...this.owned(actor, childId),
          caseId: input.caseId ?? null,
          askedOn: input.askedOn,
          respondent: input.respondent,
          respondentName: input.respondentName?.trim() || null,
          response: input.response,
          tribesNamed: input.tribesNamed ?? [],
          note: input.note?.trim() || null,
        })
        .returning();
      await this.audit(tx, childId, 'icwa.inquiry-recorded', { response: input.response });
      return row;
    });
  }

  /** One open affiliation per child and tribe; a change needs a reason (FR5.22–5.23). */
  affiliation(
    actor: ActorContext,
    childId: string,
    input: {
      tribe: string;
      status: string;
      source: string;
      effectiveOn: string;
      reason?: string | undefined;
    },
  ) {
    return this.uow.run(actor, async (tx) => {
      await this.child(tx, childId);
      await assertCodes(tx, this.codes, [
        { field: 'tribe', table: 'tribe', value: input.tribe },
        { field: 'status', table: 'affiliation-status', value: input.status },
      ]);
      const [open] = await tx.db
        .select()
        .from(tribalAffiliation)
        .where(
          and(
            eq(tribalAffiliation.childPersonId, childId),
            eq(tribalAffiliation.tribe, input.tribe),
            isNull(tribalAffiliation.endedOn),
          ),
        );
      if (open) {
        if (!input.reason?.trim())
          throw fieldError('reason', 'REASON_REQUIRED', 'Give the reason the affiliation changes.');
        await tx.db
          .update(tribalAffiliation)
          .set({
            endedOn: input.effectiveOn,
            updatedBy: actor.userId,
            updatedAt: tx.now,
            version: open.version + 1,
          })
          .where(eq(tribalAffiliation.id, open.id));
      }
      const [row] = await tx.db
        .insert(tribalAffiliation)
        .values({
          ...this.owned(actor, childId),
          tribe: input.tribe,
          status: input.status,
          source: input.source.trim(),
          effectiveOn: input.effectiveOn,
          reason: input.reason?.trim() || null,
        })
        .returning();
      await this.audit(tx, childId, 'icwa.affiliation-recorded', {
        tribe: input.tribe,
        status: input.status,
      });
      return row;
    });
  }

  /** A new provisional determination (versioned); the previous confirmed one stays until confirmed. */
  determine(
    actor: ActorContext,
    childId: string,
    input: {
      applies: boolean;
      tribe?: string | undefined;
      basis: string;
      determinedOn: string;
      retroactiveReview?: boolean | undefined;
    },
  ) {
    return this.uow.run(actor, async (tx) => {
      await this.child(tx, childId);
      await assertCodes(tx, this.codes, [{ field: 'tribe', table: 'tribe', value: input.tribe ?? null }]);
      await this.notFuture(tx, 'determinedOn', input.determinedOn);
      const versions = await this.determinations(tx, childId);
      if (versions.some((v) => ['provisional', 'submitted', 'returned'].includes(v.status)))
        throw new InvalidTransitionError('Finish the determination in progress first.');
      const { definition, version } = await this.defs.currentWorkflow(tx, ICWA_WORKFLOW);
      const [row] = await tx.db
        .insert(icwaDetermination)
        .values({
          ...this.owned(actor, childId),
          versionNo: (versions[0]?.versionNo ?? 0) + 1,
          status: definition.initial,
          workflowVersion: version,
          applies: input.applies,
          tribe: input.tribe ?? null,
          basis: input.basis.trim(),
          determinedOn: input.determinedOn,
          retroactiveReview: input.retroactiveReview ?? false,
        })
        .returning();
      await this.audit(tx, childId, 'icwa.determination-recorded', {
        applies: input.applies,
        tribe: input.tribe ?? null,
      });
      return row;
    });
  }

  async checks(tx: Tx, row: DeterminationRow) {
    const inquiries = await tx.db
      .select({ id: icwaInquiry.id })
      .from(icwaInquiry)
      .where(eq(icwaInquiry.childPersonId, row.childPersonId));
    const tribeOk = !row.applies || Boolean(row.tribe);
    return [
      {
        key: 'inquiry-recorded',
        label: 'At least one inquiry recorded',
        met: inquiries.length > 0,
        detail: `${inquiries.length} recorded`,
      },
      {
        key: 'tribe-when-applies',
        label: "The child's tribe when ICWA applies",
        met: tribeOk,
        detail: tribeOk ? 'Recorded' : 'Choose the tribe',
      },
    ];
  }

  submit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.determination(tx, id);
      await this.access.assertWritable(tx, row.childPersonId);
      const definition = await this.defs.workflowAt(tx, ICWA_WORKFLOW, row.workflowVersion);
      const checks = await this.checks(tx, row);
      const next = planTransition(
        definition,
        row.status,
        'submit',
        { userId: actor.userId, roles: caps },
        (g) => Boolean(checks.find((c) => c.key === g)?.met),
      );
      const updated = await this.save(tx, row, { status: next.to, submittedBy: actor.userId });
      const [child] = await this.persons.summaries(tx, [row.childPersonId]);
      await this.approvals.submit(tx, {
        subjectType: ICWA_RECORD,
        subjectId: id,
        recordType: 'person',
        recordId: row.childPersonId,
        kind: 'icwa.determination',
        title: `ICWA determination · ${child ? `${child.givenName} ${child.familyName}` : 'child'}`,
        summary: row.applies ? `Applies (${row.tribe})` : 'Does not apply',
        dueAt: addHours(tx.now, 48),
      });
      await this.audit(tx, row.childPersonId, 'icwa.determination-submitted', { determinationId: id });
      return updated;
    });
  }

  reasonToKnow(tx: Tx, childId: string) {
    return reasonToKnow(tx, childId);
  }

  determinations(tx: Tx, childId: string) {
    return determinations(tx, childId);
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const row = await this.determination(tx, request.subjectId);
    await this.access.assertWritable(tx, row.childPersonId);
    const definition = await this.defs.workflowAt(tx, ICWA_WORKFLOW, row.workflowVersion);
    const action = decision === 'approve' ? 'confirm' : 'return';
    const next = planTransition(definition, row.status, action, actor);
    if (action === 'confirm') {
      assertCanApprove(definition, 'confirm', request.submittedBy, actor);
      for (const v of await this.determinations(tx, row.childPersonId))
        if (v.status === 'confirmed' && v.id !== row.id) await this.save(tx, v, { status: 'superseded' });
    }
    await this.save(tx, row, { status: next.to, decidedBy: actor.userId, decisionNote: note ?? null });
    await this.audit(
      tx,
      row.childPersonId,
      `icwa.determination-${action === 'confirm' ? 'confirmed' : 'returned'}`,
      {
        applies: row.applies,
        note,
      },
    );
  }

  private async determination(tx: Tx, id: string): Promise<DeterminationRow> {
    const [row] = await tx.db.select().from(icwaDetermination).where(eq(icwaDetermination.id, id));
    if (!row) throw new NotFoundError('Determination not found');
    return row;
  }

  private async save(tx: Tx, current: DeterminationRow, changes: Partial<DeterminationRow>) {
    const [row] = await tx.db
      .update(icwaDetermination)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(icwaDetermination.id, current.id), eq(icwaDetermination.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this determination. Reload it.');
    return row;
  }

  private async child(tx: Tx, childId: string, caseId?: string) {
    const [p] = await this.persons.summaries(tx, [childId]);
    if (!p) throw new NotFoundError('Person not found');
    await this.access.assertWritable(tx, childId, caseId); // Increment 139
    return p;
  }

  private async notFuture(tx: Tx, field: string, on: string) {
    if (on > (await this.calendar.today(tx)))
      throw fieldError(field, 'IN_FUTURE', 'The date cannot be in the future.');
  }

  private owned(actor: ActorContext, childId: string) {
    return {
      agencyId: actor.agencyId,
      childPersonId: childId,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    };
  }

  private audit(tx: Tx, childId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: 'person', entityId: childId, after });
  }
}
