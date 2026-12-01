import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { paPayment, purchaseAuthorization, vendor } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq, isNull, ne } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { NUMBERING, type Numbering } from '../../workflow/workflow.api.js';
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
import { Vendors } from './vendors.js';

const WORKFLOW = 'finance.pa-payment';
const KIND = 'finance.pa-payment';
const CHAIN = 'finance.pa-payment-chain';
const LEVEL_LABEL: Record<string, string> = { fiscal: 'fiscal supervisor', manager: 'program manager' };
/** Approvals link to the purchase payments page. */
export const PURCHASES_RECORD = 'finance.purchases';

export interface InvoiceInput {
  readonly invoiceNumber: string;
  readonly invoiceOn: string;
  readonly serviceOn: string;
  readonly amountCents: number;
  /** Increment 72: the active vendor paid; required when `finance.vendor-settings` says so. */
  readonly vendorId?: string | undefined;
  /** Increment 168 (FD 14 image 8): Payment Method* (code table `pa-payment-method`). */
  readonly paymentMethod: string;
  readonly storeReceiptId?: string | undefined;
  readonly reportable1099?: boolean | undefined;
  /** Code table `form-1099-type`; `not-applicable` when not reportable. */
  readonly type1099?: string | undefined;
}

type PaymentRow = typeof paPayment.$inferSelect;

/** What is still payable on an authorization: its amount less invoices not returned. */
export function remainingCents(
  amountCents: number,
  payments: readonly { status: string; amountCents: number }[],
) {
  return amountCents - payments.filter((p) => p.status !== 'returned').reduce((n, p) => n + p.amountCents, 0);
}

/**
 * Payments against approved purchase authorizations (reference flow `pa-payment-approval`, FD 14;
 * increment 46). The finance worker enters the vendor's invoice; the server refuses an invoice
 * number the vendor already used and an amount above what is left on the authorization. The fiscal
 * supervisor approves it, and a vendor payment run pays it (status `paid` when the run is approved).
 */
@Injectable()
export class PaPayments implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    private readonly vendors: Vendors,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  onModuleInit(): void {
    this.registry.register({ kinds: [KIND], decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a) });
  }

  enter(actor: ActorContext, purchaseId: string, input: InvoiceInput) {
    return this.uow.run(actor, async (tx) => {
      const [pa] = await tx.db
        .select()
        .from(purchaseAuthorization)
        .where(eq(purchaseAuthorization.id, purchaseId));
      if (!pa) throw new NotFoundError('Purchase authorization not found');
      if (pa.status !== 'approved')
        throw new InvalidTransitionError('Only an approved purchase authorization can be paid.');
      // Increment 72 (FR8.21): only an active vendor with its statewide number is paid.
      const required =
        String(
          (await this.defs.decide(tx, 'finance.vendor-settings', { setting: 'require-vendor' })).outputs[0]?.[
            'value'
          ] ?? '',
        ) === 'yes';
      if (required && !input.vendorId) {
        const message = 'Choose the active vendor to pay.';
        throw new ValidationError(message, [{ field: 'vendorId', code: 'REQUIRED', message }]);
      }
      const paid = input.vendorId ? await this.vendors.active(tx, input.vendorId) : null;
      // Increment 186 (FIN-VEN-9): the vendor's 1099 defaults when the payment does not say.
      const reportable1099 = input.reportable1099 ?? paid?.reportable1099 ?? false;
      const type1099 = reportable1099 ? (input.type1099 ?? paid?.type1099 ?? '') : 'not-applicable';
      await assertCodes(tx, this.codes, [
        { field: 'paymentMethod', table: 'pa-payment-method', value: input.paymentMethod },
        { field: 'type1099', table: 'form-1099-type', value: type1099 },
      ]);
      if (reportable1099 && type1099 === 'not-applicable') {
        const message = 'Choose the 1099 type of a reportable payment.';
        throw new ValidationError(message, [{ field: 'type1099', code: 'INVALID', message }]);
      }
      const vendorName = paid?.legalName ?? pa.vendor;
      await this.check(tx, { ...pa, vendor: vendorName }, input);
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const levels = await chainLevels(this.defs, tx, CHAIN, input.amountCents);
      const [row] = await tx.db
        .insert(paPayment)
        .values({
          agencyId: actor.agencyId,
          purchaseAuthorizationId: pa.id,
          caseId: pa.caseId,
          vendor: vendorName,
          vendorId: paid?.id ?? null,
          invoiceNumber: input.invoiceNumber.trim(),
          invoiceOn: input.invoiceOn,
          serviceOn: input.serviceOn,
          amountCents: input.amountCents,
          paymentMethod: input.paymentMethod,
          storeReceiptId: input.storeReceiptId?.trim() || null,
          reportable1099,
          type1099,
          // Increment 186 (FD 14 image 8 Payment ID, FIN-PA-13): issued when the invoice is entered.
          paymentNumber: await this.numbering.next(tx, 'payment'),
          status: definition.initial,
          workflowVersion: version,
          levels,
          submittedBy: actor.userId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await this.submitLevel(tx, row!, pa, 0);
      await tx.audit({
        action: 'finance.pa-payment-entered',
        entityType: PURCHASES_RECORD,
        entityId: pa.id,
        after: { paymentId: row!.id, invoiceNumber: row!.invoiceNumber, amountCents: input.amountCents },
      });
      return row;
    });
  }

  /** Duplicate invoice, the amount left on the authorization, and dates not in the future. */
  private async check(tx: Tx, pa: typeof purchaseAuthorization.$inferSelect, input: InvoiceInput) {
    const bad = (field: string, message: string) =>
      new ValidationError(message, [{ field, code: 'INVALID', message }]);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(
      tx.now,
    );
    if (input.invoiceOn > today) throw bad('invoiceOn', 'The invoice date cannot be in the future.');
    if (input.serviceOn > today) throw bad('serviceOn', 'Pay only for a service already delivered.');
    const sameVendor = await tx.db
      .select({ invoiceNumber: paPayment.invoiceNumber, vendor: paPayment.vendor })
      .from(paPayment)
      .where(ne(paPayment.status, 'returned'));
    const number = input.invoiceNumber.trim().toLowerCase();
    if (
      sameVendor.some(
        (p) =>
          p.vendor.trim().toLowerCase() === pa.vendor.trim().toLowerCase() &&
          p.invoiceNumber.toLowerCase() === number,
      )
    )
      throw bad(
        'invoiceNumber',
        'This vendor has already been paid or is being paid for this invoice number.',
      );
    const own = await tx.db.select().from(paPayment).where(eq(paPayment.purchaseAuthorizationId, pa.id));
    const left = remainingCents(pa.amountCents, own);
    if (input.amountCents > left)
      throw bad('amountCents', `Only $${(left / 100).toFixed(2)} is left on this authorization.`);
  }

  private async submitLevel(
    tx: Tx,
    row: PaymentRow,
    pa: { id: string; authorizationNumber: string | null; vendor: string },
    index: number,
  ) {
    const level = row.levels[index] ?? 'fiscal';
    await this.approvals.submit(tx, {
      subjectType: KIND,
      subjectId: row.id,
      recordType: PURCHASES_RECORD,
      recordId: pa.id,
      kind: KIND,
      title: `Purchase payment (${LEVEL_LABEL[level] ?? level}) · ${pa.authorizationNumber ?? ''}`,
      summary: `${pa.vendor} · invoice ${row.invoiceNumber} · $${(row.amountCents / 100).toFixed(2)}`.slice(
        0,
        120,
      ),
      dueAt: addHours(tx.now, 48),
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
    if (decision !== 'approve' && !note?.trim())
      throw new ValidationError('Give the reason for returning the payment.', []);
    // The increment 46 workflow had a single fiscal supervisor approval and no levels.
    if (!definition.transitions.some((t) => t.action === 'approve-fiscal')) {
      const action = decision === 'approve' ? 'approve' : 'return';
      const next = planTransition(definition, row.status, action, actor);
      if (action === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
      await this.saveDecision(tx, row, { status: next.to }, actor, note);
      return;
    }
    const step = decideLevel(definition, row, decision, note, actor, request.submittedBy, tx.now);
    await this.saveDecision(
      tx,
      row,
      { status: step.status, approvedLevels: step.approvedLevels, approvals: step.approvals },
      actor,
      note,
    );
    if (decision === 'approve' && !step.last) {
      const [pa] = await tx.db
        .select()
        .from(purchaseAuthorization)
        .where(eq(purchaseAuthorization.id, row.purchaseAuthorizationId));
      await this.submitLevel(tx, row, pa!, step.approvedLevels);
    }
  }

  private async saveDecision(
    tx: Tx,
    row: PaymentRow,
    changes: Partial<PaymentRow>,
    actor: Actor,
    note: string | undefined,
  ) {
    await tx.db
      .update(paPayment)
      .set({
        ...changes,
        decidedBy: actor.userId,
        decisionNote: note ?? null,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(paPayment.id, row.id));
    await tx.audit({
      action: `finance.pa-payment-${changes.status}`,
      entityType: PURCHASES_RECORD,
      entityId: row.purchaseAuthorizationId,
      after: { paymentId: row.id, level: row.levels[row.approvedLevels], note },
    });
  }

  private async load(tx: Tx, id: string): Promise<PaymentRow> {
    const [row] = await tx.db.select().from(paPayment).where(eq(paPayment.id, id));
    if (!row) throw new NotFoundError('Payment not found');
    return row;
  }

  /** A vendor run takes every approved payment not yet in a run. */
  async build(tx: Tx, runId: string): Promise<{ count: number; total: number }> {
    const rows = await tx.db
      .update(paPayment)
      .set({ runId, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(paPayment.status, 'approved'), isNull(paPayment.runId)))
      .returning({ amountCents: paPayment.amountCents });
    return { count: rows.length, total: rows.reduce((n, r) => n + r.amountCents, 0) };
  }

  /** The run's approval pays them; its cancellation releases them for the next run. */
  async settle(
    tx: Tx,
    runId: string,
    outcome: 'paid' | 'released',
    actor: Actor | null = null,
  ): Promise<void> {
    const rows = await tx.db.select().from(paPayment).where(eq(paPayment.runId, runId));
    if (outcome === 'paid' && actor) {
      for (const row of rows) {
        const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
        planTransition(definition, row.status, 'pay', actor);
      }
    }
    if (rows.length === 0) return;
    await tx.db
      .update(paPayment)
      .set(
        outcome === 'paid'
          ? { status: 'paid', updatedBy: tx.actor.userId, updatedAt: tx.now }
          : { runId: null, updatedBy: tx.actor.userId, updatedAt: tx.now },
      )
      .where(eq(paPayment.runId, runId));
  }

  async forRun(tx: Tx, runId: string) {
    const rows = await tx.db
      .select({
        id: paPayment.id,
        caseId: paPayment.caseId,
        vendor: paPayment.vendor,
        invoiceNumber: paPayment.invoiceNumber,
        serviceOn: paPayment.serviceOn,
        amountCents: paPayment.amountCents,
        status: paPayment.status,
        authorizationNumber: purchaseAuthorization.authorizationNumber,
        vendorNumber: vendor.vendorNumber,
      })
      .from(paPayment)
      .innerJoin(purchaseAuthorization, eq(purchaseAuthorization.id, paPayment.purchaseAuthorizationId))
      .leftJoin(vendor, eq(vendor.id, paPayment.vendorId))
      .where(eq(paPayment.runId, runId))
      .orderBy(asc(paPayment.vendor));
    return rows;
  }
}
