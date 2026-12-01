import { sql } from 'drizzle-orm';
import { check, date, index, integer, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { financeSchema, paymentRun } from './finance.js';
import { subsidyAgreement, subsidyRatePeriod } from './finance-subsidy.js';
import { agency } from './platform.js';
import { providerRef } from './provider.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Increment 273 (ADR-014; ADP4-39 and the payment side of GAP3-10…3-21, ADP3-35…3-42): one payment
 * line of a guardianship or adoption subsidy in a `subsidy` payment run. A line is the part of a month
 * one approved rate period pays: its payee is the rate period's provider, its days are the payable
 * days (inside the approved period, the agreement and its end, minus approved suspensions), and its
 * amount follows Q9 (a whole month pays the monthly amount; a partial month pays daily rate × days,
 * daily rate = monthly × 12 / 365). Money is integer cents.
 *
 * Idempotent: a rate period's month is paid once. The partial unique index holds every line that is
 * not cancelled, so a second run of the month pays only what the first did not (for example a rate
 * period approved after the first run), and a cancelled run frees its lines for the next one.
 */
export const subsidyPayment = financeSchema
  .table(
    'subsidy_payment',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      runId: uuid('run_id')
        .notNull()
        .references(() => paymentRun.id),
      agreementId: uuid('agreement_id')
        .notNull()
        .references(() => subsidyAgreement.id),
      ratePeriodId: uuid('rate_period_id')
        .notNull()
        .references(() => subsidyRatePeriod.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      childPersonId: uuid('child_person_id').notNull(),
      /** guardianship | adoption (the agreement's program, for the history and the totals). */
      program: text('program').notNull(),
      /** The payee: the rate period's provider (the agreement's first provider when the period names none). */
      providerRefId: uuid('provider_ref_id')
        .notNull()
        .references(() => providerRef.id),
      /** First day of the month paid. */
      periodMonth: date('period_month').notNull(),
      /** First and last payable day of the line (suspended days inside are not counted in `days`). */
      serviceFrom: date('service_from').notNull(),
      serviceTo: date('service_to').notNull(),
      days: integer('days').notNull(),
      monthlyCents: integer('monthly_cents').notNull(),
      dailyRateCents: integer('daily_rate_cents').notNull(),
      amountCents: integer('amount_cents').notNull(),
      /** Code value (funding-source): title-iv-e, state (Q8: agreement type + approved eligible IV-E). */
      fundingSource: text('funding_source').notNull(),
      /** draft | approved | cancelled (with the run). */
      status: text('status').notNull(),
      /** Payment ID: one per payee in a run; Payment Detail ID: the line's own (as maintenance, 186). */
      paymentNumber: text('payment_number'),
      detailNumber: text('detail_number'),
    },
    (t) => [
      check('subsidy_payment_status_check', sql`${t.status} in ('draft', 'approved', 'cancelled')`),
      check('subsidy_payment_program_check', sql`${t.program} in ('guardianship', 'adoption')`),
      check('subsidy_payment_funding_check', sql`${t.fundingSource} in ('title-iv-e', 'state')`),
      check('subsidy_payment_amount_check', sql`${t.amountCents} >= 0 AND ${t.days} > 0`),
      check('subsidy_payment_dates_check', sql`${t.serviceTo} >= ${t.serviceFrom}`),
      uniqueIndex('subsidy_payment_period_month_uq')
        .on(t.ratePeriodId, t.periodMonth)
        .where(sql`${t.status} <> 'cancelled'`),
      index('subsidy_payment_run_idx').on(t.runId),
      index('subsidy_payment_agreement_idx').on(t.agreementId, t.periodMonth),
      tenantIsolation('subsidy_payment'),
    ],
  )
  .enableRLS();
