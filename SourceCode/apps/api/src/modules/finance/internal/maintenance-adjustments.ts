import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { maintenanceAdjustment, payment } from '@ccwis/db';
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
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { type AdjustmentInput, netCents } from './ancillary-adjustments.js';

const WORKFLOW = 'finance.maintenance-adjustment';
const KIND = 'finance.maintenance-adjustment';
/** Approvals link to the maintenance payments page. */
export const MAINTENANCE_RECORD = 'finance.maintenance';

type Adjustment = typeof maintenanceAdjustment.$inferSelect;

/**
 * Adjustments to approved maintenance (board) payments (increment 59, Q48-2): the ancillary
 * adjustment flow applied to the monthly board payments. The finance worker enters a supplement or a
 * recovery with a reason; a recovery cannot take back more than the provider nets for the payment.
 * The fiscal supervisor approves it, and the next maintenance run settles it: a supplement adds to
 * what the run pays, a recovery offsets it. The run's title IV-E total moves with adjustments of
 * IV-E payments, so the federal claim reflects the correction.
 */
@Injectable()
export class MaintenanceAdjustments implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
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
      const [p] = await tx.db.select().from(payment).where(eq(payment.id, paymentId));
      if (!p) throw new NotFoundError('Payment not found');
      if (p.status !== 'approved')
        throw new InvalidTransitionError('Only a payment of an approved maintenance run is adjusted.');
      await assertCodes(tx, this.codes, [
        { field: 'reason', table: 'adjustment-reason', value: input.reason },
      ]);
      const signed = input.direction === 'recovery' ? -input.amountCents : input.amountCents;
      const own = await tx.db
        .select()
        .from(maintenanceAdjustment)
        .where(eq(maintenanceAdjustment.paymentId, paymentId));
      const net = netCents(p.amountCents, own);
      if (net + signed < 0) {
        const message = `Only $${(net / 100).toFixed(2)} can be recovered from this payment.`;
        throw new ValidationError(message, [{ field: 'amountCents', code: 'INVALID', message }]);
      }
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const [row] = await tx.db
        .insert(maintenanceAdjustment)
        .values({
          agencyId: actor.agencyId,
          paymentId,
          caseId: p.caseId,
          childPersonId: p.childPersonId,
          providerRefId: p.providerRefId,
          serviceFrom: p.serviceFrom,
          serviceTo: p.serviceTo,
          fundingSource: p.fundingSource,
          amountCents: signed,
          reason: input.reason,
          note: input.note.trim(),
          status: definition.initial,
          workflowVersion: version,
          submittedBy: actor.userId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      const provider = await this.providers.get(tx, p.providerRefId);
      await this.approvals.submit(tx, {
        subjectType: KIND,
        subjectId: row!.id,
        recordType: MAINTENANCE_RECORD,
        recordId: paymentId,
        kind: KIND,
        title: `Maintenance ${input.direction} · ${provider.name}`.slice(0, 120),
        summary:
          `${p.serviceFrom.slice(0, 7)} · ${input.reason} · $${(input.amountCents / 100).toFixed(2)} · ${input.note.trim()}`.slice(
            0,
            120,
          ),
        dueAt: addHours(tx.now, 48),
      });
      await tx.audit({
        action: 'finance.maintenance-adjustment-entered',
        entityType: MAINTENANCE_RECORD,
        entityId: paymentId,
        after: { adjustmentId: row!.id, amountCents: signed, reason: input.reason },
      });
      return row;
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
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, row.status, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
    else if (!note?.trim()) throw new ValidationError('Give the reason for returning the adjustment.', []);
    await tx.db
      .update(maintenanceAdjustment)
      .set({
        status: next.to,
        decidedBy: actor.userId,
        decisionNote: note ?? null,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(maintenanceAdjustment.id, row.id));
    await tx.audit({
      action: `finance.maintenance-adjustment-${next.to}`,
      entityType: MAINTENANCE_RECORD,
      entityId: row.paymentId,
      after: { adjustmentId: row.id, note },
    });
  }

  private async load(tx: Tx, id: string): Promise<Adjustment> {
    const [row] = await tx.db.select().from(maintenanceAdjustment).where(eq(maintenanceAdjustment.id, id));
    if (!row) throw new NotFoundError('Adjustment not found');
    return row;
  }

  /** A maintenance run takes every approved adjustment not yet in a run (recoveries are negative). */
  async build(tx: Tx, runId: string): Promise<{ count: number; total: number; ive: number }> {
    const rows = await tx.db
      .update(maintenanceAdjustment)
      .set({ runId, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(maintenanceAdjustment.status, 'approved'), isNull(maintenanceAdjustment.runId)))
      .returning({
        amountCents: maintenanceAdjustment.amountCents,
        fundingSource: maintenanceAdjustment.fundingSource,
      });
    return {
      count: rows.length,
      total: rows.reduce((n, r) => n + r.amountCents, 0),
      ive: rows.filter((r) => r.fundingSource === 'title-iv-e').reduce((n, r) => n + r.amountCents, 0),
    };
  }

  /** The run's approval settles them; its cancellation releases them for the next run. */
  async settle(tx: Tx, runId: string, outcome: 'settled' | 'released', actor: Actor | null = null) {
    const rows = await tx.db
      .select()
      .from(maintenanceAdjustment)
      .where(eq(maintenanceAdjustment.runId, runId));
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
      .update(maintenanceAdjustment)
      .set(
        outcome === 'settled'
          ? { status: 'settled', updatedBy: tx.actor.userId, updatedAt: tx.now }
          : { runId: null, updatedBy: tx.actor.userId, updatedAt: tx.now },
      )
      .where(eq(maintenanceAdjustment.runId, runId));
  }

  async forRun(tx: Tx, runId: string) {
    const rows = await tx.db
      .select()
      .from(maintenanceAdjustment)
      .where(eq(maintenanceAdjustment.runId, runId))
      .orderBy(asc(maintenanceAdjustment.createdAt));
    const out = [];
    for (const r of rows)
      out.push({
        id: r.id,
        caseId: r.caseId,
        providerName: (await this.providers.get(tx, r.providerRefId)).name,
        serviceFrom: r.serviceFrom,
        serviceTo: r.serviceTo,
        fundingSource: r.fundingSource,
        reason: r.reason,
        amountCents: r.amountCents,
        status: r.status,
      });
    return out;
  }
}
