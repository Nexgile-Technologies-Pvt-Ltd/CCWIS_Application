import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { receivable, receivableTransaction } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { listableCases, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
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
  NUMBERING,
  type Numbering,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { FinanceApprovers } from './finance-approvers.js';
import { localDate } from './months.js';
import { ReceivableSources } from './receivable-sources.js';

const WORKFLOW = 'finance.receivable';
const KIND = 'finance.receivable';
/** Approvals link to the receivables page. */
export const RECEIVABLE_RECORD = 'finance.receivables';

export interface ReceivableInput {
  readonly providerRefId: string;
  readonly reason: string;
  /** Increment 187 (FIN-AR-12): Reason* in words; the coded reason is the receivable type. */
  readonly note: string;
  readonly notes?: string | undefined;
  readonly amountCents: number;
  /** Increment 168 (S1 r133-134): the finance supervisor it goes to. */
  readonly approverId?: string | undefined;
  /** Increment 169 (FD 14 image 14): the original payment, and Collection Status*. */
  readonly originalPaymentType?: string | undefined;
  readonly originalPaymentId?: string | undefined;
  readonly collectionStatus: string;
  readonly identifiedOn?: string | undefined;
}
export interface ReceiptInput {
  readonly amountCents: number;
  readonly receivedOn: string;
  readonly method: string;
  readonly reference?: string | undefined;
  /** Increment 169 (S1 r163-165): Payment Type* and Notes. */
  readonly paymentType: string;
  readonly note?: string | undefined;
}

type Row = typeof receivable.$inferSelect;

/**
 * Accounts receivable (reference flows `manual-ar` and `add-receipt-overpayment-collection-history`,
 * FD 14; increment 60, Q48-1): money a provider owes the agency. The finance worker enters one for
 * the fiscal supervisor, or a payment run raises one when the recoveries it settles exceed what it
 * pays the provider. Receipts and offsets from later runs collect it; at a zero balance it is
 * collected. The run's cash total never goes below zero for a provider.
 */
@Injectable()
export class Receivables implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly approvers: FinanceApprovers,
    private readonly sources: ReceivableSources,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
  ) {}

  onModuleInit(): void {
    this.registry.register({ kinds: [KIND], decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a) });
  }

  /**
   * Receivables with their collections, newest first, and the providers a receivable can name.
   * Increment 139: one tied to a case shows only when the case is listable for finance.payment.read.
   */
  list(actor: ActorContext, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const all = await tx.db.select().from(receivable).orderBy(desc(receivable.createdAt)).limit(200);
      const shown = await listableCases(
        this.cases,
        tx,
        caps,
        ['finance.payment.read'],
        all.map((r) => r.caseId),
      );
      const rows = all.filter((r) => !r.caseId || shown.has(r.caseId));
      const collections = rows.length
        ? await tx.db
            .select()
            .from(receivableTransaction)
            .where(
              inArray(
                receivableTransaction.receivableId,
                rows.map((r) => r.id),
              ),
            )
            .orderBy(asc(receivableTransaction.createdAt))
        : [];
      const providers = await this.providers.list(tx);
      const name = (id: string) => providers.find((p) => p.id === id)?.name ?? 'Provider';
      return {
        payees: providers.map((p) => ({ id: p.id, name: p.name })),
        receivables: rows.map((r) => ({
          ...r,
          providerName: name(r.providerRefId),
          collections: collections.filter((c) => c.receivableId === r.id),
        })),
      };
    });
  }

  create(actor: ActorContext, input: ReceivableInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      await assertCodes(tx, this.codes, [
        { field: 'reason', table: 'receivable-reason', value: input.reason },
        { field: 'collectionStatus', table: 'collection-status', value: input.collectionStatus },
      ]);
      const provider = await this.providers.get(tx, input.providerRefId);
      const today = localDate(tx.now, await this.calendar.timeZone(tx));
      const identifiedOn = input.identifiedOn ?? today;
      if (identifiedOn > today) {
        const message = 'The date identified cannot be in the future.';
        throw new ValidationError(message, [{ field: 'identifiedOn', code: 'INVALID', message }]);
      }
      // Increment 169 (S1 r129-130): the original payment fills the client, case and service period.
      const original =
        input.originalPaymentType && input.originalPaymentId
          ? await this.sources.resolve(
              tx,
              provider.id,
              input.originalPaymentType,
              input.originalPaymentId,
              await this.calendar.timeZone(tx),
            )
          : null;
      // Increment 139's rule: a payment of a case the worker cannot list is not offered either.
      if (
        original &&
        !(await listableCases(this.cases, tx, caps, ['finance.payment.read'], [original.caseId])).size
      ) {
        const message = "Choose one of the provider's paid payments.";
        throw new ValidationError(message, [{ field: 'originalPaymentId', code: 'INVALID', message }]);
      }
      const assignedTo = await this.approvers.route(tx, input.approverId);
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const [row] = await tx.db
        .insert(receivable)
        .values({
          agencyId: actor.agencyId,
          providerRefId: provider.id,
          source: 'manual',
          reason: input.reason,
          note: input.note.trim(),
          notes: input.notes?.trim() || null,
          originalCents: input.amountCents,
          balanceCents: input.amountCents,
          caseId: original?.caseId ?? null,
          originalPaymentType: original?.type ?? null,
          originalPaymentId: original?.id ?? null,
          clientPersonId: original?.clientPersonId ?? null,
          serviceFrom: original?.serviceFrom ?? null,
          serviceTo: original?.serviceTo ?? null,
          identifiedOn,
          collectionStatus: input.collectionStatus,
          collectionStatusOn: today,
          status: definition.initial,
          workflowVersion: version,
          submittedBy: actor.userId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await this.approvals.submit(tx, {
        subjectType: KIND,
        subjectId: row!.id,
        recordType: RECEIVABLE_RECORD,
        recordId: row!.id,
        kind: KIND,
        title: `Receivable · ${provider.name}`.slice(0, 120),
        summary: `${input.reason} · $${(input.amountCents / 100).toFixed(2)} · ${input.note.trim()}`.slice(
          0,
          120,
        ),
        dueAt: addHours(tx.now, 48),
        assignedTo,
      });
      await tx.audit({
        action: 'finance.receivable-entered',
        entityType: RECEIVABLE_RECORD,
        entityId: row!.id,
        after: {
          providerRefId: provider.id,
          amountCents: input.amountCents,
          reason: input.reason,
          originalPaymentId: original?.id ?? null,
          collectionStatus: input.collectionStatus,
        },
      });
      return row;
    });
  }

  /** A receipt reduces the balance; at zero the receivable is collected. */
  receipt(actor: ActorContext, id: string, input: ReceiptInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      if (row.status !== 'open') throw new InvalidTransitionError('Only an open receivable takes a receipt.');
      await assertCodes(tx, this.codes, [
        { field: 'method', table: 'receipt-method', value: input.method },
        { field: 'paymentType', table: 'receivable-payment-type', value: input.paymentType },
      ]);
      const bad = (field: string, message: string) =>
        new ValidationError(message, [{ field, code: 'INVALID', message }]);
      if (input.amountCents > row.balanceCents)
        throw bad('amountCents', `The balance is $${(row.balanceCents / 100).toFixed(2)}.`);
      const today = localDate(tx.now, await this.calendar.timeZone(tx));
      if (input.receivedOn > today) throw bad('receivedOn', 'The receipt date cannot be in the future.');
      await tx.db.insert(receivableTransaction).values({
        agencyId: actor.agencyId,
        receivableId: id,
        kind: 'receipt',
        amountCents: input.amountCents,
        receivedOn: input.receivedOn,
        method: input.method,
        reference: input.reference?.trim() || null,
        paymentType: input.paymentType,
        note: input.note?.trim() || null,
        status: 'posted',
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      const balance = await reduceBalance(this.defs, tx, row, input.amountCents, {
        userId: actor.userId,
        roles: caps,
      });
      await tx.audit({
        action: 'finance.receivable-receipt',
        entityType: RECEIVABLE_RECORD,
        entityId: id,
        after: { amountCents: input.amountCents, method: input.method, balanceCents: balance },
      });
      return { id, balanceCents: balance };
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
    else if (!note?.trim()) throw new ValidationError('Give the reason for returning the receivable.', []);
    await tx.db
      .update(receivable)
      .set({
        status: next.to,
        receivableNumber: action === 'approve' ? await this.numbering.next(tx, 'receivable') : null,
        decidedBy: actor.userId,
        decisionNote: note ?? null,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(receivable.id, row.id));
    await tx.audit({
      action: `finance.receivable-${next.to === 'open' ? 'established' : next.to}`,
      entityType: RECEIVABLE_RECORD,
      entityId: row.id,
      after: { note },
    });
  }

  private load(tx: Tx, id: string): Promise<Row> {
    return loadReceivable(tx, id);
  }
}

export async function loadReceivable(tx: Tx, id: string): Promise<Row> {
  const [row] = await tx.db.select().from(receivable).where(eq(receivable.id, id));
  if (!row) throw new NotFoundError('Receivable not found');
  return row;
}

/** A collection reduces the balance; at zero the receivable is collected. */
export async function reduceBalance(
  defs: DefinitionReader,
  tx: Tx,
  row: Row,
  cents: number,
  actor: Actor,
): Promise<number> {
  const balance = row.balanceCents - cents;
  let status = row.status;
  if (balance === 0) {
    const definition = await defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
    status = planTransition(definition, row.status, 'collect', actor).to;
  }
  await tx.db
    .update(receivable)
    .set({ balanceCents: balance, status, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(eq(receivable.id, row.id));
  return balance;
}
