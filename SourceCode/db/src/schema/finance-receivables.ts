import { date, integer, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { financeSchema, paymentRun } from './finance.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * An account receivable: money a provider owes the agency (reference flow `manual-ar`, FD 14
 * "Account Receivable / Provider Overpayments"; increment 60, Q48-1). The reference names
 * receivables, payment plans and notices but traces no steps; the steps are the product team's.
 *
 * A receivable is entered by the finance worker and approved by the fiscal supervisor, or raised by a
 * payment run when an approved recovery cannot be offset against what the run pays the provider. It
 * is collected by receipts and by offsets from later payment runs. Money is integer cents.
 */
export const receivable = financeSchema
  .table(
    'receivable',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      /** `AR-26-00001`, given when the receivable is established. */
      receivableNumber: text('receivable_number'),
      providerRefId: uuid('provider_ref_id').notNull(),
      caseId: uuid('case_id').references(() => serviceCase.id),
      /** manual | run-shortfall */
      source: text('source').notNull(),
      /** The run whose recoveries could not be offset (source run-shortfall). */
      sourceRunId: uuid('source_run_id').references(() => paymentRun.id),
      /** Code table `receivable-reason` (the receivable type). */
      reason: text('reason').notNull(),
      /** Increment 187 (FD 14 image 14 Reason*, FIN-AR-12): the reason in words, required. */
      note: text('note').notNull(),
      /** Increment 187 (FD 14 image 14 Notes): optional. */
      notes: text('notes'),
      originalCents: integer('original_cents').notNull(),
      balanceCents: integer('balance_cents').notNull(),
      /** pending (raised by a run not yet approved) | submitted | open | returned | collected | cancelled */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
      /**
       * Increment 169 (S1 Fin016 r129-130, FD 14 image 14 "Select Original Payment"): the payment the
       * provider was overpaid on. Type: code table `receivable-payment-type` (`foster-care` = a
       * maintenance payment, `ancillary-payment`); id: that payment's row.
       */
      originalPaymentType: text('original_payment_type'),
      originalPaymentId: uuid('original_payment_id'),
      /** Increment 169 (S1 r145 Client ID / Client Name): the child the payment was for. */
      clientPersonId: uuid('client_person_id'),
      /** Increment 169 (S1 r145 Date Identified, From, To): when it was found, and the service period. */
      identifiedOn: date('identified_on'),
      serviceFrom: date('service_from'),
      serviceTo: date('service_to'),
      /** Increment 169 (FD 14 images 14 and 16): code table `collection-status`, and its date. */
      collectionStatus: text('collection_status'),
      collectionStatusOn: date('collection_status_on'),
    },
    (t) => [
      uniqueIndex('receivable_number_uq').on(t.agencyId, t.receivableNumber),
      tenantIsolation('receivable'),
    ],
  )
  .enableRLS();

/**
 * One collection against a receivable (reference flow `add-receipt-overpayment-collection-history`):
 * a receipt the finance worker records, or an offset a payment run takes from what it pays the
 * provider. An offset is pending until its run is approved, and voided if the run is cancelled.
 */
export const receivableTransaction = financeSchema
  .table(
    'receivable_transaction',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      receivableId: uuid('receivable_id')
        .notNull()
        .references(() => receivable.id),
      /** receipt | offset | write-off | reversal (increment 168) */
      kind: text('kind').notNull(),
      /** Positive: what the collection reduces the balance by. */
      amountCents: integer('amount_cents').notNull(),
      receivedOn: date('received_on').notNull(),
      /** Code table `receipt-method` (receipts); `offset` or `write-off` otherwise. */
      method: text('method').notNull(),
      reference: text('reference'),
      runId: uuid('run_id').references(() => paymentRun.id),
      /**
       * Offsets: pending | posted | voided. Receipts: posted | reversed. Write-offs (increment 73):
       * requested | posted | returned.
       */
      status: text('status').notNull(),
      /** Write-offs (increment 73, Q60-1): code table `receivable-write-off-reason`. */
      reason: text('reason'),
      /** Why a write-off is asked for, or why a receipt was reversed. */
      note: text('note'),
      /** Write-offs: version of `finance.receivable-write-off`. */
      workflowVersion: integer('workflow_version'),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
      /**
       * Increment 168 (S1 Fin021/Fin022): a reversal (kind `reversal`) names the receipt it reverses;
       * requested | posted | returned, like a write-off. Its reason is code table
       * `receipt-reversal-reason`.
       */
      reversesId: uuid('reverses_id'),
      /** Increment 169 (S1 r165, receipts): code table `receivable-payment-type` (Payment Type*). */
      paymentType: text('payment_type'),
    },
    () => [tenantIsolation('receivable_transaction')],
  )
  .enableRLS();

/**
 * A payment plan for a receivable (increment 169; FD 14 image 9 "Payment Plan Details"): the
 * finance worker sets one of percentage, monthly amount or number of months; the other two and the
 * end date are calculated from the balance and the start date. A new plan replaces the current one
 * (status `replaced`). The sources show no approval; the plan does not yet change how runs offset
 * (open questions Q169-2 and Q169-3).
 */
export const receivablePaymentPlan = financeSchema
  .table(
    'receivable_payment_plan',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      receivableId: uuid('receivable_id')
        .notNull()
        .references(() => receivable.id),
      /** percentage | monthly-amount | number-of-months: the value the worker set. */
      option: text('option').notNull(),
      percent: integer('percent').notNull(),
      monthlyCents: integer('monthly_cents').notNull(),
      months: integer('months').notNull(),
      /** The balance the plan was calculated from. */
      balanceCents: integer('balance_cents').notNull(),
      startOn: date('start_on').notNull(),
      endOn: date('end_on').notNull(),
      /** Reasons and Additional Information. */
      reasons: text('reasons'),
      /** active | replaced */
      status: text('status').notNull(),
    },
    () => [tenantIsolation('receivable_payment_plan')],
  )
  .enableRLS();
