import { sql } from 'drizzle-orm';
import { boolean, date, integer, jsonb, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { financeSchema, paymentRun } from './finance.js';
import { vendor } from './finance-vendors.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * A purchase authorization for flex-fund spending on a service in the case's service plan (reference
 * FD 03 Vendor Authorization, FD 14; increment 45). The approval chain depends on the amount
 * (`finance.purchase-authorization-chain`): each level in turn; the last issues the authorization
 * number. Money is integer cents. (Moved out of finance.ts in increment 168; the table is unchanged
 * apart from the increment 168 columns.)
 */
export const purchaseAuthorization = financeSchema
  .table(
    'purchase_authorization',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      childPersonId: uuid('child_person_id'),
      planItemId: uuid('plan_item_id'),
      vendor: text('vendor').notNull(),
      service: text('service').notNull(),
      amountCents: integer('amount_cents').notNull(),
      neededOn: date('needed_on'),
      /** draft (increment 238) | submitted | approved | returned | denied (increment 238) | cancelled */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      /** The approval levels for the amount, in order (e.g. supervisor, manager, fiscal). */
      levels: text('levels').array().notNull(),
      /** How many levels have approved. */
      approvedLevels: integer('approved_levels').notNull().default(0),
      /** [{ level, by, at, note }] */
      approvals: jsonb('approvals').notNull().default([]),
      authorizationNumber: text('authorization_number'),
      submittedBy: uuid('submitted_by'),
      decisionNote: text('decision_note'),
      /** Increment 168 (FD 14 Service Log Details): the service period and why it is needed. */
      startOn: date('start_on'),
      endOn: date('end_on'),
      justification: text('justification'),
      /** Increment 168: the vendor chosen from the vendor register (the name is copied to `vendor`). */
      vendorId: uuid('vendor_id').references(() => vendor.id),
      /** Increment 168 (FD 14 Fiscal Category Code*): code table `fiscal-category`, set at funding approval. */
      fiscalCategory: text('fiscal_category'),
      /**
       * Increment 186 (MAP Case Module r51-52, FIN-PA-1): the service log entry (Service ID) the
       * purchase pays for, checked against the case's service log through the casework contract.
       */
      serviceLogId: uuid('service_log_id'),
      /**
       * Increment 238 (OOH-44, Route Funding Approval): the user the waiting level was sent to, or
       * null for everyone holding the level's approver role ("assigned to all Fiscal Supervisors").
       */
      assignedTo: uuid('assigned_to'),
      /** Increment 238 (OOH-42): the worker's note to the case supervisor (pre-filled from a setting). */
      supervisorNote: text('supervisor_note'),
      /** Increment 238 (OOH-44 payment approval): code table `pa-payment-method` (e.g. Check). */
      paymentMethod: text('payment_method'),
    },
    () => [tenantIsolation('purchase_authorization')],
  )
  .enableRLS();

/**
 * A vendor's invoice paid against an approved purchase authorization (reference flow
 * `pa-payment-approval`, FD 14; increment 46): entered by the finance worker, approved by the fiscal
 * supervisor, then paid in a vendor payment run. One invoice number per vendor (duplicate check).
 */
export const paPayment = financeSchema
  .table(
    'pa_payment',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      purchaseAuthorizationId: uuid('purchase_authorization_id')
        .notNull()
        .references(() => purchaseAuthorization.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      vendor: text('vendor').notNull(),
      /** Increment 72: the active vendor paid (finance.vendor; foreign key in migration 0100). */
      vendorId: uuid('vendor_id'),
      invoiceNumber: text('invoice_number').notNull(),
      invoiceOn: date('invoice_on').notNull(),
      serviceOn: date('service_on').notNull(),
      amountCents: integer('amount_cents').notNull(),
      /** submitted | approved | returned | paid */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      /** The vendor payment run that pays it (null until a run picks it up). */
      /** The approval levels for the amount, in order (increment 54, Q46-1). */
      levels: text('levels')
        .array()
        .notNull()
        .default(sql`ARRAY['fiscal']::text[]`),
      approvedLevels: integer('approved_levels').notNull().default(0),
      /** [{ level, by, at, note }] */
      approvals: jsonb('approvals').notNull().default([]),
      runId: uuid('run_id').references(() => paymentRun.id),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
      /** Increment 168 (FD 14 Payment Approval): code table `pa-payment-method` (Payment Method*). */
      paymentMethod: text('payment_method'),
      /** Increment 168: the store receipt behind the actual cost (optional). */
      storeReceiptId: text('store_receipt_id'),
      /** Increment 168: 1099 Reportable and 1099 Type (code table `form-1099-type`). */
      reportable1099: boolean('reportable_1099').notNull().default(false),
      type1099: text('type_1099'),
      /** Increment 186 (S1 Fin013, FD 14 images 8 and 15 Payment ID): issued when the invoice is entered. */
      paymentNumber: text('payment_number'),
      /** Increment 186 (S1 r99 Check Status): code table `check-status`. */
      checkStatus: text('check_status'),
      /** Increment 186 (Payment Date): the agency date its vendor run was approved. */
      paidOn: date('paid_on'),
    },
    (t) => [
      uniqueIndex('pa_payment_invoice_uq')
        .on(t.agencyId, t.vendor, t.invoiceNumber)
        .where(sql`status <> 'returned'`),
      tenantIsolation('pa_payment'),
    ],
  )
  .enableRLS();
