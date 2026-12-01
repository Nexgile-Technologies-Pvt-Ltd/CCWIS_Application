import { ForbiddenError, InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { ancillaryPayment } from '@ccwis/db';
import { type Actor, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  assertCanReadCase,
  assertNotSealedCase,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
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
import { chainLevels, decideLevel } from './approval-chain.js';
import { CHILD_CARE_TYPE, ChildCareCalculator, type ChildCareRequest } from './child-care-calculator.js';
import { FINANCE_CASE_READ, financeCaseLink } from './finance-case.js';

/** Finance staff who read a case's provider expenses, each within its data scope (increment 135). */
const ANCILLARY_OVERSIGHT = ['finance.ancillary.review', 'finance.payment.approve', FINANCE_CASE_READ];

const WORKFLOW = 'finance.ancillary-payment';
const CHAIN = 'finance.ancillary-chain';
const KIND = 'finance.ancillary-payment';
const LEVEL_LABEL: Record<string, string> = {
  supervisor: 'case supervisor',
  review: 'finance review',
  fiscal: 'fiscal supervisor',
};

export interface AncillaryInput {
  readonly placementId: string;
  readonly paymentType: string;
  readonly fromOn: string;
  readonly toOn: string;
  /** Required unless calculated (child care, increment 160): then it must equal the calculation. */
  readonly amountCents?: number | undefined;
  readonly comments?: string | undefined;
  /** Increment 160: the inputs of a child-care payment; the server calculates the amount. */
  readonly childCare?: ChildCareRequest | undefined;
}

type Row = typeof ancillaryPayment.$inferSelect;

/**
 * Ancillary payments (reference flow `ancillary-payment`, FD 14; increment 47): one-time provider
 * expenses for a child's placement, outside the board rate. The family worker requests; the levels of
 * `finance.ancillary-chain` approve in turn (case supervisor, finance review, fiscal supervisor);
 * an ancillary payment run pays the approved ones. The reference never checks the caller's role
 * (D-1555); here every level does.
 */
@Injectable()
export class AncillaryPayments implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    private readonly childCare: ChildCareCalculator,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [KIND],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
      link: financeCaseLink,
    });
  }

  view(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertCanReadCase(ctx, actor, caps, {
        oversight: ANCILLARY_OVERSIGHT,
        granted: await this.cases.hasReadGrant(tx, caseId, caps),
      });
      const rows = await tx.db
        .select()
        .from(ancillaryPayment)
        .where(eq(ancillaryPayment.caseId, caseId))
        .orderBy(desc(ancillaryPayment.createdAt));
      const payments = [];
      for (const r of rows)
        payments.push({
          ...r,
          providerName: (await this.providers.get(tx, r.providerRefId)).name,
          nextLevel: r.status === 'submitted' ? (r.levels[r.approvedLevels] ?? null) : null,
        });
      return {
        canRequest:
          caps.includes('finance.ancillary.use') && !ctx.sealed && ctx.familyWorkerId === actor.userId,
        payments,
      };
    });
  }

  request(actor: ActorContext, caseId: string, input: AncillaryInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      if (!caps.includes('finance.ancillary.use') || ctx.familyWorkerId !== actor.userId)
        throw new ForbiddenError('Only the family worker of this case requests provider expenses.');
      assertNotSealedCase(ctx);
      const bad = (field: string, message: string) =>
        new ValidationError(message, [{ field, code: 'INVALID', message }]);
      await assertCodes(tx, this.codes, [
        { field: 'paymentType', table: 'ancillary-payment-type', value: input.paymentType },
      ]);
      const placement = await this.cases.placement(tx, input.placementId);
      if (placement.caseId !== caseId) throw bad('placementId', 'Choose a placement of this case.');
      if (!['approved', 'ended'].includes(placement.status))
        throw bad('placementId', 'Choose an approved placement.');
      if (input.toOn < input.fromOn) throw bad('toOn', 'The end date cannot be before the start date.');
      // Placement instants as dates in the agency's time zone.
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) });
      const start = day.format(placement.startAt);
      const end = placement.endAt ? day.format(placement.endAt) : null;
      if (input.fromOn < start || (end && input.toOn > end))
        throw bad('fromOn', `The dates must fall within the placement (${start} to ${end ?? 'now'}).`);
      // Increment 160: a child-care payment's amount is calculated from the child-care tables.
      const isChildCare = input.paymentType === CHILD_CARE_TYPE;
      if (isChildCare !== Boolean(input.childCare))
        throw bad(
          'childCare',
          isChildCare ? 'Enter the child care to calculate.' : 'Only child care is calculated.',
        );
      const calculation = input.childCare
        ? await this.childCare.calculate(tx, placement, {
            ...input.childCare,
            fromOn: input.fromOn,
            toOn: input.toOn,
          })
        : null;
      const amountCents = calculation?.result.amountCents ?? input.amountCents;
      if (amountCents === undefined || amountCents <= 0) throw bad('amountCents', 'Enter the cost cap.');
      if (calculation && input.amountCents !== undefined && input.amountCents !== amountCents)
        throw bad('amountCents', `The calculated child-care amount is ${amountCents} cents.`);
      const levels = await chainLevels(this.defs, tx, CHAIN, amountCents);
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const [row] = await tx.db
        .insert(ancillaryPayment)
        .values({
          agencyId: actor.agencyId,
          caseId,
          placementId: placement.placementId,
          childPersonId: placement.childPersonId,
          providerRefId: placement.providerId,
          paymentType: input.paymentType,
          fromOn: input.fromOn,
          toOn: input.toOn,
          amountCents,
          calculation,
          comments: input.comments?.trim() || null,
          status: definition.initial,
          workflowVersion: version,
          levels,
          submittedBy: actor.userId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await this.submitLevel(tx, row!, ctx.caseNumber, 0);
      await tx.audit({
        action: 'finance.ancillary-payment-requested',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: {
          id: row!.id,
          paymentType: input.paymentType,
          amountCents,
          levels,
          ...(calculation ? { ruleRefs: calculation.result.ruleRefs } : {}),
        },
      });
      return row;
    });
  }

  /** The worker withdraws a request still waiting for approval. */
  cancel(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const ctx = await this.cases.context(tx, row.caseId);
      if (ctx.familyWorkerId !== actor.userId)
        throw new ForbiddenError('Only the family worker of this case withdraws its requests.');
      assertNotSealedCase(ctx);
      const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
      const step = planTransition(definition, row.status, 'cancel', { userId: actor.userId, roles: caps });
      if (step.to === row.status) throw new InvalidTransitionError('Nothing to withdraw.');
      await tx.db
        .update(ancillaryPayment)
        .set({ status: step.to, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(ancillaryPayment.id, id));
      await this.approvals.cancelFor(tx, id);
      await tx.audit({
        action: 'finance.ancillary-payment-cancelled',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { id },
      });
      return { id, status: step.to };
    });
  }

  private async submitLevel(tx: Tx, row: Row, caseNumber: string, index: number) {
    const level = row.levels[index]!;
    const provider = await this.providers.get(tx, row.providerRefId);
    await this.approvals.submit(tx, {
      subjectType: KIND,
      subjectId: row.id,
      recordType: SERVICE_CASE_RECORD,
      recordId: row.caseId,
      kind: KIND,
      title: `Ancillary payment (${LEVEL_LABEL[level] ?? level}) · ${caseNumber}`,
      summary:
        `${row.paymentType} · ${provider.name} · ${row.fromOn} to ${row.toOn} · $${(row.amountCents / 100).toFixed(2)}`.slice(
          0,
          120,
        ),
      dueAt: addHours(tx.now, 72),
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
    const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
    // Q45-2: the supervisor level belongs to the case's own supervisor.
    if (row.levels[row.approvedLevels] === 'supervisor') {
      const ctx = await this.cases.context(tx, row.caseId);
      if (ctx.supervisorId !== actor.userId)
        throw new ForbiddenError("Only the case's own supervisor approves at the supervisor level.");
      assertNotSealedCase(ctx);
    }
    const step = decideLevel(definition, row, decision, note, actor, request.submittedBy, tx.now);
    await tx.db
      .update(ancillaryPayment)
      .set({
        status: step.status,
        approvedLevels: step.approvedLevels,
        approvals: step.approvals,
        decisionNote: decision === 'approve' ? row.decisionNote : (note ?? null),
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(ancillaryPayment.id, row.id));
    if (decision === 'approve' && !step.last) {
      const ctx = await this.cases.context(tx, row.caseId);
      await this.submitLevel(tx, row, ctx.caseNumber, step.approvedLevels);
    }
    const outcome = decision === 'approve' ? (step.last ? 'approved' : 'level-approved') : 'returned';
    await tx.audit({
      action: `finance.ancillary-payment-${outcome}`,
      entityType: SERVICE_CASE_RECORD,
      entityId: row.caseId,
      after: { id: row.id, level: step.level, note },
    });
  }

  private async load(tx: Tx, id: string): Promise<Row> {
    const [row] = await tx.db.select().from(ancillaryPayment).where(eq(ancillaryPayment.id, id));
    if (!row) throw new NotFoundError('Ancillary payment not found');
    return row;
  }

  /** An ancillary run takes every approved payment not yet in a run. */
  async build(tx: Tx, runId: string): Promise<{ count: number; total: number }> {
    const rows = await tx.db
      .update(ancillaryPayment)
      .set({ runId, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(ancillaryPayment.status, 'approved'), isNull(ancillaryPayment.runId)))
      .returning({ amountCents: ancillaryPayment.amountCents });
    return { count: rows.length, total: rows.reduce((n, r) => n + r.amountCents, 0) };
  }

  /** The run's approval pays them; its cancellation releases them for the next run. */
  async settle(tx: Tx, runId: string, outcome: 'paid' | 'released', actor: Actor | null = null) {
    const rows = await tx.db.select().from(ancillaryPayment).where(eq(ancillaryPayment.runId, runId));
    if (rows.length === 0) return;
    if (outcome === 'paid' && actor)
      for (const row of rows)
        planTransition(
          await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion),
          row.status,
          'pay',
          actor,
        );
    await tx.db
      .update(ancillaryPayment)
      .set(
        outcome === 'paid'
          ? { status: 'paid', updatedBy: tx.actor.userId, updatedAt: tx.now }
          : { runId: null, updatedBy: tx.actor.userId, updatedAt: tx.now },
      )
      .where(eq(ancillaryPayment.runId, runId));
  }

  async forRun(tx: Tx, runId: string) {
    const rows = await tx.db
      .select()
      .from(ancillaryPayment)
      .where(eq(ancillaryPayment.runId, runId))
      .orderBy(asc(ancillaryPayment.fromOn));
    const out = [];
    for (const r of rows)
      out.push({
        id: r.id,
        caseId: r.caseId,
        providerName: (await this.providers.get(tx, r.providerRefId)).name,
        paymentType: r.paymentType,
        fromOn: r.fromOn,
        toOn: r.toOn,
        amountCents: r.amountCents,
        status: r.status,
      });
    return out;
  }
}
