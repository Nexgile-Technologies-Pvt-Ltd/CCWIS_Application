import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { tribalDisclosure } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertNotSealedCase, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { IcwaAccess } from './icwa-access.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DOCUMENT_DIRECTORY, type DocumentDirectory } from '../../documents/documents.api.js';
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
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { ICWA_RECORD } from '../icwa.api.js';
import { fieldError } from './icwa.store.js';

const WORKFLOW = 'icwa.tribal-disclosure';
const KIND = 'icwa.tribal-disclosure';
const TIMER = 'icwa-records-due';
const DAY = 86_400_000;

type Row = typeof tribalDisclosure.$inferSelect;
export interface DisclosureRequest {
  readonly caseId: string;
  readonly tribe: string;
  readonly kind: string;
  readonly contents: readonly string[];
  readonly requestedOn: string;
  readonly note?: string | undefined;
}
export interface DisclosureRelease {
  readonly method: string;
  readonly disclosedOn: string;
  readonly documentIds?: readonly string[] | undefined;
  readonly dataAgreementRef?: string | undefined;
}

/**
 * Records shared with a child's tribe (increment 79; Q22-1). Minnesota: on the tribe's request, at any
 * stage, the agency gives access to all files about the child, and may require a data-protection
 * agreement first (Minn. Stat. 260.771 subd. 2d; 260.761 subd. 2(g), 6a). Federal: the placement record
 * within 14 days (25 CFR 23.141); records follow a transfer to tribal court (25 CFR 23.119). The worker
 * records the request (a due-date timer starts), the case supervisor approves the release when the
 * agency requires it, and the worker records what was shared, how and when. Everything is audited.
 */
@Injectable()
export class IcwaDisclosures implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: IcwaAccess,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(DOCUMENT_DIRECTORY) private readonly documents: DocumentDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  onModuleInit(): void {
    this.registry.register({ kinds: [KIND], decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a) });
  }

  list(tx: Tx, childId: string) {
    return tx.db
      .select()
      .from(tribalDisclosure)
      .where(eq(tribalDisclosure.childPersonId, childId))
      .orderBy(desc(tribalDisclosure.requestedOn), desc(tribalDisclosure.createdAt));
  }

  request(actor: ActorContext, childId: string, input: DisclosureRequest) {
    return this.uow.run(actor, (tx) => this.open(tx, childId, input));
  }

  /** Opens a request (also from a transfer to tribal court); the due date follows `icwa.settings`. */
  async open(tx: Tx, childId: string, input: DisclosureRequest & { transferId?: string }): Promise<Row> {
    const ctx = await this.cases.context(tx, input.caseId);
    assertNotSealedCase(ctx); // Increment 139
    if (!ctx.members.some((m) => m.personId === childId && m.roles.includes('child')))
      throw fieldError('caseId', 'NOT_A_CHILD', 'The child is not a child of this case.');
    await assertCodes(tx, this.codes, [
      { field: 'tribe', table: 'tribe', value: input.tribe },
      { field: 'kind', table: 'disclosure-kind', value: input.kind },
      { field: 'contents', table: 'disclosure-content', value: [...input.contents] },
    ]);
    if (!input.contents.length) throw fieldError('contents', 'REQUIRED', 'Choose what is to be shared.');
    const today = await this.calendar.today(tx);
    if (input.requestedOn > today)
      throw fieldError('requestedOn', 'IN_FUTURE', 'The date cannot be in the future.');
    const days = Number(await this.setting(tx, `${input.kind}-days`)) || 0;
    const dueOn = days
      ? new Date(Date.parse(`${input.requestedOn}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10)
      : null;
    const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
    const [row] = await tx.db
      .insert(tribalDisclosure)
      .values({
        agencyId: tx.actor.agencyId,
        childPersonId: childId,
        caseId: input.caseId,
        tribe: input.tribe,
        kind: input.kind,
        contents: [...input.contents],
        requestedOn: input.requestedOn,
        dueOn,
        transferId: input.transferId ?? null,
        status: definition.initial,
        workflowVersion: version,
        note: input.note?.trim() || null,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning();
    if (dueOn && ctx.familyWorkerId)
      await this.timers.start(tx, {
        recordType: ICWA_RECORD,
        recordId: row!.id,
        key: TIMER,
        label: `Records for the tribe due · ${ctx.caseNumber}`,
        dueAt: new Date(`${dueOn}T23:59:00Z`),
        ownerUserId: ctx.familyWorkerId,
        ruleRef: `icwa.settings#${input.kind}-days`,
      });
    await this.audit(tx, row!, 'icwa.records-requested', { kind: input.kind, tribe: input.tribe, dueOn });
    return row!;
  }

  /** Sent to the case supervisor, or straight to ready when the agency needs no approval. */
  submit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.work(actor, id, async (tx, row) => {
      const me: Actor = { userId: actor.userId, roles: caps };
      const approval = (await this.setting(tx, 'disclosure-approval')) !== 'no';
      const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
      const next = planTransition(definition, row.status, approval ? 'submit' : 'ready', me);
      const updated = await this.save(tx, row, { status: next.to, submittedBy: actor.userId });
      if (approval) {
        const ctx = await this.cases.context(tx, row.caseId);
        await this.approvals.submit(tx, {
          subjectType: KIND,
          subjectId: row.id,
          recordType: ICWA_RECORD,
          recordId: row.childPersonId,
          kind: KIND,
          title: `Records for the tribe · ${ctx.caseNumber}`,
          summary: `${row.kind} · ${row.contents.join(', ')}`.slice(0, 120),
          dueAt: addHours(tx.now, 48),
        });
      }
      await this.audit(tx, row, approval ? 'icwa.records-submitted' : 'icwa.records-ready', {});
      return updated;
    });
  }

  release(actor: ActorContext, id: string, input: DisclosureRelease, caps: readonly string[]) {
    return this.work(actor, id, async (tx, row) => {
      await assertCodes(tx, this.codes, [
        { field: 'method', table: 'disclosure-method', value: input.method },
      ]);
      if (input.disclosedOn > (await this.calendar.today(tx)) || input.disclosedOn < row.requestedOn)
        throw fieldError('disclosedOn', 'INVALID', 'The date is between the request and today.');
      if ((await this.setting(tx, 'require-data-agreement')) === 'yes' && !input.dataAgreementRef?.trim())
        throw fieldError(
          'dataAgreementRef',
          'REQUIRED',
          'The agency requires the tribe’s data-protection agreement before sharing.',
        );
      for (const documentId of input.documentIds ?? []) {
        const doc = await this.documents.facts(tx, documentId);
        if (doc.subjectId !== row.caseId || !doc.completed)
          throw fieldError('documentIds', 'INVALID', 'Choose completed documents of this case.');
      }
      const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
      const next = planTransition(definition, row.status, 'disclose', { userId: actor.userId, roles: caps });
      const updated = await this.save(tx, row, {
        status: next.to,
        method: input.method,
        disclosedOn: input.disclosedOn,
        disclosedBy: actor.userId,
        documentIds: [...(input.documentIds ?? [])],
        dataAgreementRef: input.dataAgreementRef?.trim() || null,
      });
      await this.timers.satisfy(tx, row.id, TIMER);
      await this.audit(tx, row, 'icwa.records-disclosed', {
        method: input.method,
        documents: input.documentIds?.length ?? 0,
        contents: row.contents,
      });
      return updated;
    });
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const row = await this.load(tx, request.subjectId);
    const ctx = await this.cases.context(tx, row.caseId);
    if (ctx.supervisorId !== actor.userId)
      throw new ForbiddenError('Only the supervisor of the case approves sharing its records.');
    const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, row.status, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
    else if (!note?.trim()) throw new ValidationError('Give the reason for returning the request.', []);
    await this.save(tx, row, { status: next.to, decidedBy: actor.userId, decisionNote: note ?? null });
    await this.audit(tx, row, `icwa.records-${action === 'approve' ? 'approved' : 'returned'}`, { note });
  }

  private work<T>(actor: ActorContext, id: string, fn: (tx: Tx, row: Row) => Promise<T>) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      if (row.status === 'disclosed') throw new InvalidTransitionError('These records were already shared.');
      await this.access.assertWritable(tx, row.childPersonId, row.caseId);
      return fn(tx, row);
    });
  }

  private async load(tx: Tx, id: string): Promise<Row> {
    const [row] = await tx.db.select().from(tribalDisclosure).where(eq(tribalDisclosure.id, id));
    if (!row) throw new NotFoundError('Records request not found');
    return row;
  }

  private async save(tx: Tx, current: Row, changes: Partial<Row>) {
    const [row] = await tx.db
      .update(tribalDisclosure)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(tribalDisclosure.id, current.id), eq(tribalDisclosure.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this request. Reload it.');
    return row;
  }

  async setting(tx: Tx, setting: string): Promise<string> {
    return String((await this.defs.decide(tx, 'icwa.settings', { setting })).outputs[0]?.['value'] ?? '');
  }

  private audit(tx: Tx, row: Row, action: string, after: Record<string, unknown>) {
    return tx.audit({
      action,
      entityType: ICWA_RECORD,
      entityId: row.childPersonId,
      after: { disclosureId: row.id, caseId: row.caseId, ...after },
    });
  }
}
