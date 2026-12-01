import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { receivable, receivableTransaction } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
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
import { FinanceApprovers } from './finance-approvers.js';
import { localDate } from './months.js';
import { RECEIVABLE_RECORD } from './receivables.js';

const WORKFLOW = 'finance.receipt-reversal';
const KIND = 'finance.receipt-reversal';
const RECEIVABLE_WORKFLOW = 'finance.receivable';

export interface ReversalInput {
  readonly amountCents: number;
  readonly reason: string;
  readonly note?: string | undefined;
  readonly approverId?: string | undefined;
}

type Entry = typeof receivableTransaction.$inferSelect;

/**
 * Receipt reversals (increment 168; S1 Fin021 and Fin022, FD 14 image 3). A posted receipt that did
 * not clear (a check returned for insufficient funds) or was entered in error is reversed in part or
 * in full: the finance worker gives the amount and a coded reason (`receipt-reversal-reason`) and
 * sends it to a finance supervisor. Only the supervisor's approval puts the amount back on the
 * balance (and reopens a collected or written-off receivable); a denial leaves the balance as it is.
 * Before increment 168 a reversal posted at once, for the whole receipt, with a free-text reason.
 */
@Injectable()
export class ReceiptReversals implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly approvers: FinanceApprovers,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register({ kinds: [KIND], decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a) });
  }

  request(actor: ActorContext, id: string, receiptId: string, input: ReversalInput) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(receivable).where(eq(receivable.id, id));
      if (!row) throw new NotFoundError('Receivable not found');
      const receipt = await this.entry(tx, receiptId);
      if (receipt.receivableId !== id) throw new NotFoundError('Receipt not found');
      if (receipt.kind !== 'receipt' || receipt.status !== 'posted')
        throw new InvalidTransitionError('Only a posted receipt can be reversed.');
      await assertCodes(tx, this.codes, [
        { field: 'reason', table: 'receipt-reversal-reason', value: input.reason },
      ]);
      const earlier = await this.reversalsOf(tx, receiptId);
      if (earlier.some((r) => r.status === 'requested'))
        throw new InvalidTransitionError('A reversal of this receipt is already waiting for approval.');
      const left = receipt.amountCents - sum(earlier.filter((r) => r.status === 'posted'));
      if (input.amountCents > left) {
        const message = `Only $${(left / 100).toFixed(2)} of this receipt can be reversed.`;
        throw new ValidationError(message, [{ field: 'amountCents', code: 'INVALID', message }]);
      }
      const assignedTo = await this.approvers.route(tx, input.approverId);
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const note = input.note?.trim() || null;
      const [entry] = await tx.db
        .insert(receivableTransaction)
        .values({
          agencyId: actor.agencyId,
          receivableId: id,
          kind: 'reversal',
          amountCents: input.amountCents,
          receivedOn: localDate(tx.now, await this.calendar.timeZone(tx)),
          method: 'reversal',
          reference: receipt.reference,
          status: definition.initial,
          reason: input.reason,
          note,
          workflowVersion: version,
          reversesId: receiptId,
          submittedBy: actor.userId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      const provider = await this.providers.get(tx, row.providerRefId);
      await this.approvals.submit(tx, {
        subjectType: KIND,
        subjectId: entry!.id,
        recordType: RECEIVABLE_RECORD,
        recordId: id,
        kind: KIND,
        title: `Receipt reversal · ${row.receivableNumber ?? ''} · ${provider.name}`.slice(0, 120),
        summary:
          `${input.reason} · $${(input.amountCents / 100).toFixed(2)}${note ? ` · ${note}` : ''}`.slice(
            0,
            120,
          ),
        dueAt: addHours(tx.now, 48),
        assignedTo,
      });
      await tx.audit({
        action: 'finance.receivable-reversal-requested',
        entityType: RECEIVABLE_RECORD,
        entityId: id,
        after: { receiptId, amountCents: input.amountCents, reason: input.reason, assignedTo },
      });
      return { id: entry!.id, status: entry!.status };
    });
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const entry = await this.entry(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, WORKFLOW, entry.workflowVersion ?? 1);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, entry.status, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
    else if (!note?.trim()) throw new ValidationError('Give the reason for denying the reversal.', []);
    await tx.db
      .update(receivableTransaction)
      .set({
        status: next.to,
        decidedBy: actor.userId,
        decisionNote: note ?? null,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(receivableTransaction.id, entry.id));
    let after: Record<string, unknown> = { amountCents: entry.amountCents, note };
    if (action === 'approve') after = { ...after, ...(await this.post(tx, entry, actor)) };
    await tx.audit({
      action: `finance.receivable-reversal-${action === 'approve' ? 'approved' : 'denied'}`,
      entityType: RECEIVABLE_RECORD,
      entityId: entry.receivableId,
      after,
    });
  }

  /** The balance goes back up; a collected or written-off receivable reopens; a fully reversed receipt is marked. */
  private async post(tx: Tx, entry: Entry, actor: Actor) {
    const [row] = await tx.db.select().from(receivable).where(eq(receivable.id, entry.receivableId));
    if (!row) throw new NotFoundError('Receivable not found');
    let status = row.status;
    let version = row.workflowVersion;
    if (row.status !== 'open') {
      // The approver reopens it under the current version (version 3: the finance supervisor may).
      const current = await this.defs.currentWorkflow(tx, RECEIVABLE_WORKFLOW);
      status = planTransition(current.definition, row.status, 'reopen', actor).to;
      version = current.version;
    }
    const balance = row.balanceCents + entry.amountCents;
    await tx.db
      .update(receivable)
      .set({
        balanceCents: balance,
        status,
        workflowVersion: version,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(receivable.id, row.id));
    if (entry.reversesId) {
      const receipt = await this.entry(tx, entry.reversesId);
      const reversed = sum((await this.reversalsOf(tx, receipt.id)).filter((r) => r.status === 'posted'));
      if (reversed >= receipt.amountCents)
        await tx.db
          .update(receivableTransaction)
          .set({ status: 'reversed', updatedBy: actor.userId, updatedAt: tx.now })
          .where(eq(receivableTransaction.id, receipt.id));
    }
    return { before: { status: row.status, balanceCents: row.balanceCents }, status, balanceCents: balance };
  }

  private reversalsOf(tx: Tx, receiptId: string) {
    return tx.db
      .select()
      .from(receivableTransaction)
      .where(
        and(
          eq(receivableTransaction.reversesId, receiptId),
          eq(receivableTransaction.kind, 'reversal'),
          inArray(receivableTransaction.status, ['requested', 'posted']),
        ),
      );
  }

  private async entry(tx: Tx, id: string): Promise<Entry> {
    const [entry] = await tx.db.select().from(receivableTransaction).where(eq(receivableTransaction.id, id));
    if (!entry) throw new NotFoundError('Receipt not found');
    return entry;
  }
}

function sum(rows: readonly { amountCents: number }[]): number {
  return rows.reduce((n, r) => n + r.amountCents, 0);
}
