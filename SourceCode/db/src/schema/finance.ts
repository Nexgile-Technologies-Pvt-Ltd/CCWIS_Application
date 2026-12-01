import {
  boolean,
  date,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { placement, serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { person } from './person.js';
import { agency } from './platform.js';
import { providerRef } from './provider.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `finance` (data model §2.12 finance; FD 14; increment 14): monthly placement validation and
 * foster care maintenance payment runs. Money is integer cents. The funding source of each payment
 * comes from the child's approved Title IV-E determination (the reference never connected them, C72).
 */
export const financeSchema = pgSchema('finance');

/** One row per placement per month: the month is paid only when validated (pass10 V18). */
export const placementValidation = financeSchema
  .table(
    'placement_validation',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      placementId: uuid('placement_id')
        .notNull()
        .references(() => placement.id),
      removalEpisodeId: uuid('removal_episode_id').notNull(),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      providerRefId: uuid('provider_ref_id')
        .notNull()
        .references(() => providerRef.id),
      /** First day of the month validated. */
      periodMonth: date('period_month').notNull(),
      serviceFrom: date('service_from').notNull(),
      serviceTo: date('service_to').notNull(),
      days: integer('days').notNull(),
      /** pending | validated | exception */
      status: text('status').notNull(),
      /** [{ rule, message }] when the rules found problems. */
      exceptions: jsonb('exceptions'),
      validatedBy: uuid('validated_by'),
      validatedAt: timestamp('validated_at', { withTimezone: true }),
    },
    (t) => [
      uniqueIndex('placement_validation_month_uq').on(t.placementId, t.periodMonth),
      tenantIsolation('placement_validation'),
    ],
  )
  .enableRLS();

/** A monthly maintenance payment run: draft, sent for approval, approved (final). */
export const paymentRun = financeSchema
  .table(
    'payment_run',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      periodMonth: date('period_month').notNull(),
      /** maintenance (adoption and guardianship subsidies come later) */
      type: text('type').notNull(),
      /** draft | submitted | approved | returned | cancelled */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      paymentCount: integer('payment_count').notNull().default(0),
      totalCents: integer('total_cents').notNull().default(0),
      iveCents: integer('ive_cents').notNull().default(0),
      /** Increment 60: open receivables the run collects from what it pays providers. */
      offsetCents: integer('offset_cents').notNull().default(0),
      /** Increment 60: recoveries the run could not offset, raised as receivables. */
      receivableCents: integer('receivable_cents').notNull().default(0),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
      /** Increment 186 (FD 14 Payment Date): the agency date the fiscal supervisor approved the run. */
      paidOn: date('paid_on'),
    },
    () => [tenantIsolation('payment_run')],
  )
  .enableRLS();

/** One payment to a provider for a child's placement month. */
export const payment = financeSchema
  .table(
    'payment',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      runId: uuid('run_id')
        .notNull()
        .references(() => paymentRun.id),
      validationId: uuid('validation_id')
        .notNull()
        .references(() => placementValidation.id),
      caseId: uuid('case_id').notNull(),
      childPersonId: uuid('child_person_id').notNull(),
      providerRefId: uuid('provider_ref_id').notNull(),
      serviceFrom: date('service_from').notNull(),
      serviceTo: date('service_to').notNull(),
      days: integer('days').notNull(),
      dailyRateCents: integer('daily_rate_cents').notNull(),
      amountCents: integer('amount_cents').notNull(),
      /** Code value (funding-source): title-iv-e, state. */
      fundingSource: text('funding_source').notNull(),
      rateRef: text('rate_ref').notNull(),
      /** draft | approved | cancelled */
      status: text('status').notNull(),
      /**
       * Increment 186 (S1 Fin012, FD 14 image 6 Payment ID): one number per provider in a run, shared
       * by the provider's lines (the CJAMS payment statement lists every child under it).
       */
      paymentNumber: text('payment_number'),
      /** Increment 186 (FD 14 image 18 Payment Detail ID): the line's own number. */
      detailNumber: text('detail_number'),
      /** Increment 186 (FD 14 image 6 Offset Amount): the receivable offset taken from this line. */
      offsetCents: integer('offset_cents').notNull().default(0),
      /** Increment 186 (S1 r93-94): code table `check-status`. */
      checkStatus: text('check_status'),
    },
    (t) => [uniqueIndex('payment_validation_run_uq').on(t.runId, t.validationId), tenantIsolation('payment')],
  )
  .enableRLS();

/**
 * A one-time or incidental provider expense outside the monthly board rate (reference flow
 * `ancillary-payment`, FD 14; increment 47): requested by the family worker for a placement, approved
 * level by level (supervisor, finance review, fiscal supervisor) and paid in an ancillary payment run.
 */
export const ancillaryPayment = financeSchema
  .table(
    'ancillary_payment',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      placementId: uuid('placement_id')
        .notNull()
        .references(() => placement.id),
      childPersonId: uuid('child_person_id').notNull(),
      providerRefId: uuid('provider_ref_id').notNull(),
      /** Code table `ancillary-payment-type`. */
      paymentType: text('payment_type').notNull(),
      fromOn: date('from_on').notNull(),
      toOn: date('to_on').notNull(),
      /** The cost cap: the most this request pays. */
      amountCents: integer('amount_cents').notNull(),
      /** Increment 160: a calculated amount's inputs, result and trace (child care). */
      calculation: jsonb('calculation'),
      comments: text('comments'),
      /** submitted | approved | returned | cancelled | paid */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      levels: text('levels').array().notNull(),
      approvedLevels: integer('approved_levels').notNull().default(0),
      /** [{ level, by, at, note }] */
      approvals: jsonb('approvals').notNull().default([]),
      runId: uuid('run_id').references(() => paymentRun.id),
      submittedBy: uuid('submitted_by'),
      decisionNote: text('decision_note'),
      /** Increment 186 (FD 14 Payment ID): issued when the request is fully approved. */
      paymentNumber: text('payment_number'),
      /** Increment 186: the receivable offset taken from this payment by its run. */
      offsetCents: integer('offset_cents').notNull().default(0),
      /** Increment 186: code table `check-status`. */
      checkStatus: text('check_status'),
      /** Increment 186: the agency date its run was approved. */
      paidOn: date('paid_on'),
    },
    () => [tenantIsolation('ancillary_payment')],
  )
  .enableRLS();

/**
 * A correction to a paid ancillary payment (reference flow `ancillary-payment-adjustment`, FD 14;
 * increment 48): a supplement (positive) or a recovery (negative) entered by the finance worker,
 * approved by the fiscal supervisor and settled in the next ancillary payment run, where a recovery
 * offsets what the run pays.
 */
export const ancillaryAdjustment = financeSchema
  .table(
    'ancillary_adjustment',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      ancillaryPaymentId: uuid('ancillary_payment_id')
        .notNull()
        .references(() => ancillaryPayment.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      providerRefId: uuid('provider_ref_id').notNull(),
      /** Signed: a supplement is positive, a recovery negative. */
      amountCents: integer('amount_cents').notNull(),
      /** Code table `ancillary-adjustment-reason` (increment 168; `adjustment-reason` before). */
      reason: text('reason').notNull(),
      note: text('note').notNull(),
      /** submitted | approved | returned | settled */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      runId: uuid('run_id').references(() => paymentRun.id),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
      /** Increment 168 (FD 14 Service Start Date / Service End Date*): the service period adjusted. */
      serviceFrom: date('service_from'),
      serviceTo: date('service_to'),
      /**
       * Increment 186 (S1 r120, FD 14 image 11): the adjustment is its own payment. Adjustment Payment
       * ID issued at approval, the date its run paid it, and Manual (entered by the finance worker).
       */
      paymentNumber: text('payment_number'),
      paidOn: date('paid_on'),
      manual: boolean('manual').notNull().default(true),
      /** Increment 186 (FD 14 image 11 Service/Structure): code table `ancillary-payment-type`. */
      serviceStructure: text('service_structure'),
      /** Increment 186: 1099 Reportable? and 1099 Type (code table `form-1099-type`). */
      reportable1099: boolean('reportable_1099').notNull().default(false),
      type1099: text('type_1099'),
    },
    () => [tenantIsolation('ancillary_adjustment')],
  )
  .enableRLS();
