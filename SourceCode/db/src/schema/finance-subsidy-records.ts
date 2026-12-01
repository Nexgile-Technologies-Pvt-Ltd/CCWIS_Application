import { sql } from 'drizzle-orm';
import { boolean, check, date, index, integer, jsonb, text, uuid } from 'drizzle-orm/pg-core';
import { standardColumns } from './columns.js';
import { financeSchema } from './finance.js';
import {
  SUBSIDY_STATUS,
  subsidyAgreement,
  subsidyDecisionColumns,
  subsidyRatePeriod,
  type SubsidySignatures,
} from './finance-subsidy.js';
import { agency } from './platform.js';
import { providerRef } from './provider.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Increment 271 (ADR-014), part 2 (migration 0202): the records kept under a subsidy agreement in
 * effect: annual reviews, suspensions and changes (switch payee, extension). Status vocabulary and
 * the approved_* rule as in finance-subsidy.ts.
 */
/**
 * One annual review of an agreement (GAP3-22, GAP4-37…4-41; adoption Q7): the answers to the
 * program's configurable form (`form_key`, `form_version`), the Completed mark, the sign dates and
 * the supervisor's decision. An approved review is view only.
 */
export const subsidyAnnualReview = financeSchema
  .table(
    'subsidy_annual_review',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      agreementId: uuid('agreement_id')
        .notNull()
        .references(() => subsidyAgreement.id),
      reviewOn: date('review_on').notNull(),
      formKey: text('form_key').notNull(),
      formVersion: integer('form_version').notNull(),
      answers: jsonb('answers').$type<Record<string, unknown>>().notNull().default({}),
      completed: boolean('completed').notNull().default(false),
      signer1SignedOn: date('signer1_signed_on'),
      signer2SignedOn: date('signer2_signed_on'),
      directorSignedOn: date('director_signed_on'),
      signatures: jsonb('signatures').$type<SubsidySignatures>().notNull().default({}),
      /** incomplete | review | approved | denied (workflow finance.subsidy-review). */
      status: text('status').notNull(),
      ...subsidyDecisionColumns,
    },
    (t) => [
      check('subsidy_annual_review_status_check', sql`${t.status} in ${SUBSIDY_STATUS}`),
      index('subsidy_annual_review_agreement_idx').on(t.agreementId, t.reviewOn),
      tenantIsolation('subsidy_annual_review'),
    ],
  )
  .enableRLS();

/**
 * A suspension of an agreement's payments (GAP4-7…4-9, 4-33…4-36, 4-42). A system suspension is
 * made when the child re-enters care (start = removal + `auto-suspend-after-days`) and is approved on
 * creation; a worker's suspension, and any later change of start or end, waits for the supervisor.
 * `approved_from_on` / `approved_to_on` hold the dates in force: only approved dates suspend payments
 * or allow a placement (Q11).
 */
export const subsidySuspension = financeSchema
  .table(
    'subsidy_suspension',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      agreementId: uuid('agreement_id')
        .notNull()
        .references(() => subsidyAgreement.id),
      /** Code value (`subsidy-suspension-reason`). */
      reason: text('reason').notNull(),
      fromOn: date('from_on').notNull(),
      toOn: date('to_on'),
      approvedFromOn: date('approved_from_on'),
      approvedToOn: date('approved_to_on'),
      notes: text('notes'),
      /** system | worker */
      source: text('source').notNull(),
      /** The removal that started a system suspension (casework; no foreign key across modules). */
      removalId: uuid('removal_id'),
      /** incomplete | review | approved | denied (workflow finance.subsidy-suspension). */
      status: text('status').notNull(),
      ...subsidyDecisionColumns,
    },
    (t) => [
      check('subsidy_suspension_status_check', sql`${t.status} in ${SUBSIDY_STATUS}`),
      check('subsidy_suspension_source_check', sql`${t.source} in ('system', 'worker')`),
      check('subsidy_suspension_dates_check', sql`${t.toOn} IS NULL OR ${t.toOn} >= ${t.fromOn}`),
      check(
        'subsidy_suspension_approved_dates_check',
        sql`${t.approvedToOn} IS NULL OR ${t.approvedFromOn} IS NULL OR ${t.approvedToOn} >= ${t.approvedFromOn}`,
      ),
      index('subsidy_suspension_agreement_idx').on(t.agreementId),
      tenantIsolation('subsidy_suspension'),
    ],
  )
  .enableRLS();

/**
 * A change to an agreement in effect, approved by the case supervisor (increment 279): switching the
 * payee between the two guardians or adoptive parents (both need their own provider record; the open
 * rate period ends on the day before the effective date) or extending payments past the end age.
 */
export const subsidyChange = financeSchema
  .table(
    'subsidy_change',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      agreementId: uuid('agreement_id')
        .notNull()
        .references(() => subsidyAgreement.id),
      /** switch-payee | extension (code table `subsidy-change-kind`). */
      kind: text('kind').notNull(),
      effectiveOn: date('effective_on').notNull(),
      fromProviderRefId: uuid('from_provider_ref_id').references(() => providerRef.id),
      toProviderRefId: uuid('to_provider_ref_id').references(() => providerRef.id),
      /** Extension: the new end (before the maximum age). */
      extendTo: date('extend_to'),
      /** Switch: the rate period the approval ended. */
      ratePeriodId: uuid('rate_period_id').references(() => subsidyRatePeriod.id),
      reason: text('reason'),
      notes: text('notes'),
      /** incomplete | review | approved | denied (workflow finance.subsidy-change). */
      status: text('status').notNull(),
      ...subsidyDecisionColumns,
    },
    (t) => [
      check('subsidy_change_status_check', sql`${t.status} in ${SUBSIDY_STATUS}`),
      check('subsidy_change_kind_check', sql`${t.kind} in ('switch-payee', 'extension')`),
      check(
        'subsidy_change_values_check',
        sql`(${t.kind} = 'extension' AND ${t.extendTo} IS NOT NULL) OR (${t.kind} = 'switch-payee' AND ${t.toProviderRefId} IS NOT NULL)`,
      ),
      index('subsidy_change_agreement_idx').on(t.agreementId),
      tenantIsolation('subsidy_change'),
    ],
  )
  .enableRLS();
