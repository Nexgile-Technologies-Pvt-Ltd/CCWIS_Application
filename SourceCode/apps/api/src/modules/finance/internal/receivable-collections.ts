import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { receivable, receivableTransaction } from '@ccwis/db';
import {
  type Actor,
  assertCanApprove,
  planTransition,
  type WorkflowDefinition,
} from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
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

const RECEIVABLE_WORKFLOW = 'finance.receivable';
const WORKFLOW = 'finance.receivable-write-off';
const KIND = 'finance.receivable-write-off';

export interface WriteOffInput {
  readonly amountCents: number;
  readonly reason: string;
  readonly note: string;
  /** Increment 168: the finance supervisor it goes to when it needs approval (S1 r149-150). */
  readonly approverId?: string | undefined;
}

type Row = typeof receivable.$inferSelect;

/**
 * Write-offs on accounts receivable (increment 73, Q60-1). The finance worker writes off part or all
 * of an open balance with a reason; above the agency's amount (`finance.receivable-settings`
 * `write-off-approval-cents`) the write-off waits for the approver the `finance.receivable-write-off`
 * workflow names, the fiscal supervisor by default (increment 168: the one the worker picks). Audited;
 * nothing is deleted. Receipt reversals moved to `receipt-reversals.ts` (increment 168).
 */
@Injectable()
export class ReceivableCollections implements OnModuleInit {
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

  writeOff(actor: ActorContext, id: string, input: WriteOffInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      if (row.status !== 'open')
        throw new InvalidTransitionError('Only an open receivable can be written off.');
      await assertCodes(tx, this.codes, [
        { field: 'reason', table: 'receivable-write-off-reason', value: input.reason },
      ]);
      const waiting = await tx.db
        .select()
        .from(receivableTransaction)
        .where(
          and(
            eq(receivableTransaction.receivableId, id),
            eq(receivableTransaction.kind, 'write-off'),
            eq(receivableTransaction.status, 'requested'),
          ),
        );
      if (waiting.length)
        throw new InvalidTransitionError('A write-off of this receivable is already waiting for approval.');
      this.assertWithinBalance(row, input.amountCents);

      const r = await this.defs.decide(tx, 'finance.receivable-settings', {
        parameter: 'write-off-approval-cents',
      });
      const limit = Number(r.outputs[0]?.['value'] ?? 0);
      const needsApproval = input.amountCents > limit;
      const me: Actor = { userId: actor.userId, roles: caps };
      const assignedTo = needsApproval ? await this.approvers.route(tx, input.approverId) : null;
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const status = needsApproval
        ? definition.initial
        : planTransition(definition, definition.initial, 'post', me).to;
      const [entry] = await tx.db
        .insert(receivableTransaction)
        .values({
          agencyId: actor.agencyId,
          receivableId: id,
          kind: 'write-off',
          amountCents: input.amountCents,
          receivedOn: localDate(tx.now, await this.calendar.timeZone(tx)),
          method: 'write-off',
          status,
          reason: input.reason,
          note: input.note.trim(),
          workflowVersion: version,
          submittedBy: actor.userId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (needsApproval) {
        const provider = await this.providers.get(tx, row.providerRefId);
        await this.approvals.submit(tx, {
          subjectType: KIND,
          subjectId: entry!.id,
          recordType: RECEIVABLE_RECORD,
          recordId: id,
          kind: KIND,
          title: `Write-off · ${row.receivableNumber ?? ''} · ${provider.name}`.slice(0, 120),
          summary: `${input.reason} · $${(input.amountCents / 100).toFixed(2)} · ${input.note.trim()}`.slice(
            0,
            120,
          ),
          dueAt: addHours(tx.now, 48),
          assignedTo,
        });
      } else await this.post(tx, row, input.amountCents, me);
      await tx.audit({
        action: needsApproval ? 'finance.receivable-write-off-requested' : 'finance.receivable-written-off',
        entityType: RECEIVABLE_RECORD,
        entityId: id,
        after: { amountCents: input.amountCents, reason: input.reason, approvalLimitCents: limit },
      });
      return { id: entry!.id, status, needsApproval };
    });
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const [entry] = await tx.db
      .select()
      .from(receivableTransaction)
      .where(eq(receivableTransaction.id, request.subjectId));
    if (!entry) throw new NotFoundError('Write-off not found');
    const definition = await this.defs.workflowAt(tx, WORKFLOW, entry.workflowVersion ?? 1);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, entry.status, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
    else if (!note?.trim()) throw new ValidationError('Give the reason for returning the write-off.', []);
    const row = await this.load(tx, entry.receivableId);
    if (action === 'approve') {
      if (row.status !== 'open') throw new InvalidTransitionError('The receivable is no longer open.');
      this.assertWithinBalance(row, entry.amountCents);
    }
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
    if (action === 'approve') await this.post(tx, row, entry.amountCents, actor);
    await tx.audit({
      action: `finance.receivable-write-off-${action === 'approve' ? 'approved' : 'returned'}`,
      entityType: RECEIVABLE_RECORD,
      entityId: row.id,
      after: { amountCents: entry.amountCents, note },
    });
  }

  /** Reduces the balance; a receivable written off to zero ends `written-off`. */
  private async post(tx: Tx, row: Row, cents: number, actor: Actor): Promise<void> {
    const balance = row.balanceCents - cents;
    let status = row.status;
    let version = row.workflowVersion;
    if (balance === 0) {
      const { definition, version: at } = await this.definitionWith(tx, row, 'write-off');
      status = planTransition(definition, row.status, 'write-off', actor).to;
      version = at;
    }
    await tx.db
      .update(receivable)
      .set({
        balanceCents: balance,
        status,
        workflowVersion: version,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(receivable.id, row.id));
  }

  /**
   * The receivable's own workflow version, or the current one when that version predates the action
   * (receivables opened before increment 73 move to version 2 when written off or reopened).
   */
  private async definitionWith(
    tx: Tx,
    row: Row,
    action: string,
  ): Promise<{ definition: WorkflowDefinition; version: number }> {
    const own = await this.defs.workflowAt(tx, RECEIVABLE_WORKFLOW, row.workflowVersion);
    if (own.transitions.some((t) => t.action === action))
      return { definition: own, version: row.workflowVersion };
    return this.defs.currentWorkflow(tx, RECEIVABLE_WORKFLOW);
  }

  private assertWithinBalance(row: Row, cents: number): void {
    if (cents > row.balanceCents) {
      const message = `The balance is $${(row.balanceCents / 100).toFixed(2)}.`;
      throw new ValidationError(message, [{ field: 'amountCents', code: 'INVALID', message }]);
    }
  }

  private async load(tx: Tx, id: string): Promise<Row> {
    const [row] = await tx.db.select().from(receivable).where(eq(receivable.id, id));
    if (!row) throw new NotFoundError('Receivable not found');
    return row;
  }
}
