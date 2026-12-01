import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { ancillaryAdjustment, ancillaryPayment } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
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
  NUMBERING,
  type Numbering,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { FinanceApprovers } from './finance-approvers.js';
import { payeeVendors } from './vendor-lookup.js';

const WORKFLOW = 'finance.ancillary-adjustment';
const KIND = 'finance.ancillary-adjustment';
const SETTINGS = 'finance.adjustment-settings';
/** Approvals link to the ancillary payments page. */
export const ANCILLARY_RECORD = 'finance.ancillary';

export interface AdjustmentInput {
  readonly direction: 'supplement' | 'recovery';
  readonly amountCents: number;
  readonly reason: string;
  readonly note: string;
  /** Increment 168 (FD 14 image 11): the service period adjusted. */
  readonly serviceFrom?: string | undefined;
  readonly serviceTo?: string | undefined;
  /** Increment 168 (S1 r115-116): the finance supervisor it goes to. */
  readonly approverId?: string | undefined;
  /** Increment 186 (FD 14 image 11): Service/Structure (code table `ancillary-payment-type`). */
  readonly serviceStructure?: string | undefined;
  /** Increment 186: 1099 Reportable? and 1099 Type; the payee vendor's defaults when not given. */
  readonly reportable1099?: boolean | undefined;
  readonly type1099?: string | undefined;
}

type Adjustment = typeof ancillaryAdjustment.$inferSelect;

/** What the provider nets for the payment: its amount plus every adjustment not returned. */
export function netCents(
  amountCents: number,
  adjustments: readonly { status: string; amountCents: number }[],
) {
  return (
    amountCents + adjustments.filter((a) => a.status !== 'returned').reduce((n, a) => n + a.amountCents, 0)
  );
}

/**
 * Adjustments to paid ancillary payments (reference flow `ancillary-payment-adjustment`, FD 14;
 * increment 48): a supplement when the provider was paid too little, a recovery when too much. The
 * finance worker enters it with a reason; a recovery cannot take back more than the provider nets.
 * The fiscal supervisor approves it, and the next ancillary run settles it: a supplement adds to
 * what the run pays, a recovery offsets it.
 */
@Injectable()
export class AncillaryAdjustments implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly approvers: FinanceApprovers,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register({ kinds: [KIND], decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a) });
  }

  enter(actor: ActorContext, paymentId: string, input: AdjustmentInput) {
    return this.uow.run(actor, async (tx) => {
      const [payment] = await tx.db.select().from(ancillaryPayment).where(eq(ancillaryPayment.id, paymentId));
      if (!payment) throw new NotFoundError('Ancillary payment not found');
      if (payment.status !== 'paid')
        throw new InvalidTransitionError('Only a paid ancillary payment is adjusted.');
      // Increment 168 (S1 r112): the CJAMS reasons, Change in Dates and Error Correction.
      await assertCodes(tx, this.codes, [
        { field: 'reason', table: 'ancillary-adjustment-reason', value: input.reason },
      ]);
      const signed = input.direction === 'recovery' ? -input.amountCents : input.amountCents;
      const own = await tx.db
        .select()
        .from(ancillaryAdjustment)
        .where(eq(ancillaryAdjustment.ancillaryPaymentId, paymentId));
      const net = netCents(payment.amountCents, own);
      if (net + signed < 0) {
        const message = `Only $${(net / 100).toFixed(2)} can be recovered from this payment.`;
        throw new ValidationError(message, [{ field: 'amountCents', code: 'INVALID', message }]);
      }
      await this.assertWithinCap(tx, payment.amountCents, input.amountCents, own);
      const period = await this.period(tx, payment, input);
      const details = await this.details(tx, payment, input);
      const assignedTo = await this.approvers.route(tx, input.approverId);
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const [row] = await tx.db
        .insert(ancillaryAdjustment)
        .values({
          agencyId: actor.agencyId,
          ancillaryPaymentId: paymentId,
          caseId: payment.caseId,
          providerRefId: payment.providerRefId,
          amountCents: signed,
          reason: input.reason,
          note: input.note.trim(),
          serviceFrom: period.from,
          serviceTo: period.to,
          ...details,
          status: definition.initial,
          workflowVersion: version,
          submittedBy: actor.userId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      const provider = await this.providers.get(tx, payment.providerRefId);
      await this.approvals.submit(tx, {
        subjectType: KIND,
        subjectId: row!.id,
        recordType: ANCILLARY_RECORD,
        recordId: paymentId,
        kind: KIND,
        title: `Ancillary ${input.direction} · ${provider.name}`.slice(0, 120),
        summary: `${input.reason} · $${(input.amountCents / 100).toFixed(2)} · ${input.note.trim()}`.slice(
          0,
          120,
        ),
        dueAt: addHours(tx.now, 48),
        assignedTo,
      });
      await tx.audit({
        action: 'finance.ancillary-adjustment-entered',
        entityType: ANCILLARY_RECORD,
        entityId: paymentId,
        after: { adjustmentId: row!.id, amountCents: signed, reason: input.reason, assignedTo, ...period },
      });
      return row;
    });
  }

  private async setting(tx: Tx, parameter: string): Promise<string> {
    const r = await this.defs.decide(tx, SETTINGS, { parameter });
    return String(r.outputs[0]?.['value'] ?? '');
  }

  /**
   * Increment 168 (S1 r113): an adjustment cannot be more than the agency's percent (15 by default)
   * of the original payment amount, for each adjustment or for all of a payment's adjustments together
   * (`finance.adjustment-settings`).
   */
  private async assertWithinCap(
    tx: Tx,
    paymentCents: number,
    cents: number,
    own: readonly { status: string; amountCents: number }[],
  ): Promise<void> {
    const percent = Number(await this.setting(tx, 'ancillary-max-percent'));
    if (!Number.isFinite(percent) || percent <= 0) return;
    const cap = Math.floor((paymentCents * percent) / 100);
    const cumulative = (await this.setting(tx, 'ancillary-cap-scope')) === 'cumulative';
    const earlier = cumulative
      ? own.filter((a) => a.status !== 'returned').reduce((n, a) => n + Math.abs(a.amountCents), 0)
      : 0;
    if (earlier + cents > cap) {
      const left = Math.max(0, cap - earlier);
      const message = cumulative
        ? `Adjustments to this payment cannot total more than ${percent}% of the payment amount; $${(left / 100).toFixed(2)} is left.`
        : `An adjustment cannot be more than ${percent}% of the payment amount ($${(cap / 100).toFixed(2)}).`;
      throw new ValidationError(message, [{ field: 'amountCents', code: 'INVALID', message }]);
    }
  }

  /**
   * Increment 168 (FD 14 image 11): the service period adjusted. The end date is always kept (the
   * payment's own when not given); for the reasons in `ancillary-dates-reasons` (Change in Dates) both
   * dates are required.
   */
  private async period(
    tx: Tx,
    payment: { fromOn: string; toOn: string },
    input: AdjustmentInput,
  ): Promise<{ from: string; to: string }> {
    const bad = (field: string, message: string) =>
      new ValidationError(message, [{ field, code: 'INVALID', message }]);
    const datesReasons = (await this.setting(tx, 'ancillary-dates-reasons')).split(',').map((s) => s.trim());
    if (datesReasons.includes(input.reason)) {
      if (!input.serviceFrom) throw bad('serviceFrom', 'Give the new service start date.');
      if (!input.serviceTo) throw bad('serviceTo', 'Give the new service end date.');
    }
    const from = input.serviceFrom ?? payment.fromOn;
    const to = input.serviceTo ?? payment.toOn;
    if (from > to) throw bad('serviceTo', 'The service end date cannot be before the start date.');
    return { from, to };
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
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, row.status, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
    else if (!note?.trim()) throw new ValidationError('Give the reason for returning the adjustment.', []);
    // Increment 186 (S1 r120 Adjustment Payment ID): an approved adjustment is a payment of its own.
    const paymentNumber = action === 'approve' ? await this.numbering.next(tx, 'payment') : null;
    await tx.db
      .update(ancillaryAdjustment)
      .set({
        ...(paymentNumber ? { paymentNumber } : {}),
        status: next.to,
        decidedBy: actor.userId,
        decisionNote: note ?? null,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(ancillaryAdjustment.id, row.id));
    await tx.audit({
      action: `finance.ancillary-adjustment-${next.to}`,
      entityType: ANCILLARY_RECORD,
      entityId: row.ancillaryPaymentId,
      after: { adjustmentId: row.id, note, paymentNumber },
    });
  }

  /**
   * Increment 186 (FD 14 image 11): Service/Structure (the payment's own type when not given) and the
   * 1099 fields (the payee vendor's defaults when not given, FIN-VEN-9).
   */
  private async details(
    tx: Tx,
    payment: { paymentType: string; providerRefId: string },
    input: AdjustmentInput,
  ) {
    const payee = (await payeeVendors(tx, [payment.providerRefId])).get(payment.providerRefId);
    const reportable1099 = input.reportable1099 ?? payee?.reportable1099 ?? false;
    const type1099 = reportable1099 ? (input.type1099 ?? payee?.type1099 ?? '') : 'not-applicable';
    const serviceStructure = input.serviceStructure ?? payment.paymentType;
    await assertCodes(tx, this.codes, [
      { field: 'serviceStructure', table: 'ancillary-payment-type', value: serviceStructure },
      { field: 'type1099', table: 'form-1099-type', value: type1099 },
    ]);
    if (reportable1099 && type1099 === 'not-applicable') {
      const message = 'Choose the 1099 type of a reportable payment.';
      throw new ValidationError(message, [{ field: 'type1099', code: 'INVALID', message }]);
    }
    return { serviceStructure, reportable1099, type1099, manual: true };
  }

  private async load(tx: Tx, id: string): Promise<Adjustment> {
    const [row] = await tx.db.select().from(ancillaryAdjustment).where(eq(ancillaryAdjustment.id, id));
    if (!row) throw new NotFoundError('Adjustment not found');
    return row;
  }

  /** An ancillary run takes every approved adjustment not yet in a run (recoveries are negative). */
  async build(tx: Tx, runId: string): Promise<{ count: number; total: number }> {
    const rows = await tx.db
      .update(ancillaryAdjustment)
      .set({ runId, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(ancillaryAdjustment.status, 'approved'), isNull(ancillaryAdjustment.runId)))
      .returning({ amountCents: ancillaryAdjustment.amountCents });
    return { count: rows.length, total: rows.reduce((n, r) => n + r.amountCents, 0) };
  }

  /** The run's approval settles them; its cancellation releases them for the next run. */
  async settle(tx: Tx, runId: string, outcome: 'settled' | 'released', actor: Actor | null = null) {
    const rows = await tx.db.select().from(ancillaryAdjustment).where(eq(ancillaryAdjustment.runId, runId));
    if (rows.length === 0) return;
    if (outcome === 'settled' && actor)
      for (const row of rows)
        planTransition(
          await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion),
          row.status,
          'settle',
          actor,
        );
    await tx.db
      .update(ancillaryAdjustment)
      .set(
        outcome === 'settled'
          ? { status: 'settled', updatedBy: tx.actor.userId, updatedAt: tx.now }
          : { runId: null, updatedBy: tx.actor.userId, updatedAt: tx.now },
      )
      .where(eq(ancillaryAdjustment.runId, runId));
  }

  async forRun(tx: Tx, runId: string) {
    const rows = await tx.db
      .select()
      .from(ancillaryAdjustment)
      .where(eq(ancillaryAdjustment.runId, runId))
      .orderBy(asc(ancillaryAdjustment.createdAt));
    const out = [];
    for (const r of rows)
      out.push({
        id: r.id,
        caseId: r.caseId,
        providerName: (await this.providers.get(tx, r.providerRefId)).name,
        reason: r.reason,
        amountCents: r.amountCents,
        status: r.status,
      });
    return out;
  }
}
