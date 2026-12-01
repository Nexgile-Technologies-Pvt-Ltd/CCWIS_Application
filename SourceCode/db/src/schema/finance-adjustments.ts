import { date, integer, text, uuid } from 'drizzle-orm/pg-core';
import { serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { financeSchema, payment, paymentRun } from './finance.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * A correction to an approved maintenance (board) payment (increment 59, Q48-2): the same flow as
 * ancillary adjustments. The finance worker enters a supplement (positive) or a recovery (negative)
 * with a reason; the fiscal supervisor approves it; the next maintenance run settles it. The payment's
 * funding source is copied so a recovery of a title IV-E payment reduces the IV-E total of the run
 * that settles it.
 */
export const maintenanceAdjustment = financeSchema
  .table(
    'maintenance_adjustment',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      paymentId: uuid('payment_id')
        .notNull()
        .references(() => payment.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      childPersonId: uuid('child_person_id').notNull(),
      providerRefId: uuid('provider_ref_id').notNull(),
      serviceFrom: date('service_from').notNull(),
      serviceTo: date('service_to').notNull(),
      /** Copied from the payment (code table funding-source). */
      fundingSource: text('funding_source').notNull(),
      /** Signed: a supplement is positive, a recovery negative. */
      amountCents: integer('amount_cents').notNull(),
      /** Code table `adjustment-reason`. */
      reason: text('reason').notNull(),
      note: text('note').notNull(),
      /** submitted | approved | returned | settled */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      runId: uuid('run_id').references(() => paymentRun.id),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
    },
    () => [tenantIsolation('maintenance_adjustment')],
  )
  .enableRLS();
