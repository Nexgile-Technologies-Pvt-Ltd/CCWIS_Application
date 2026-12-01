import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { financeSchema } from './finance.js';
import { person } from './person.js';
import { agency } from './platform.js';
import { providerRef } from './provider.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Increment 271 (ADR-014, decision Q-SUB "video model only"): the guardianship and adoption subsidy
 * model that replaced the earlier assistance tables (dropped in increment 285). Money is integer
 * cents; dates are calendar dates (no times, D19). Every record follows one status vocabulary:
 *
 * - `incomplete`: saved by the worker, not sent (the video's "Incomplete" / "Save as draft");
 * - `review`: sent, waiting for the case supervisor (the video's "Review");
 * - `approved` / `denied`: the supervisor's decision (the video's Approved / Denied); a denied record
 *   can be corrected and sent again;
 * - `ended` (agreement only): the agreement no longer pays.
 *
 * A record that is already approved and is changed again (a suspension's start or end, a rate period
 * ended early) goes back to `review` while the values in force stay in the `approved_*` columns, so
 * payments and the placement-overlap guard always read approved values only (Q11).
 */
export const SUBSIDY_STATUS = sql.raw(`('incomplete', 'review', 'approved', 'denied')`);

/** Who decided and when; the decision date is the approval date (D6). */
export const subsidyDecisionColumns = {
  workflowVersion: integer('workflow_version').notNull(),
  submittedBy: uuid('submitted_by'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  decidedBy: uuid('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decisionNote: text('decision_note'),
};

/**
 * A drawn signature (PNG data URL from the pad) and when and by whom it was captured. Increment 274
 * (D-1, native e-signature typed or drawn): a typed signature keeps the typed name instead.
 */
export interface SubsidySignature {
  readonly method?: 'drawn' | 'typed';
  readonly dataUrl?: string;
  readonly typedName?: string;
  readonly capturedAt: string;
  readonly capturedBy: string;
}
/** Signatures by signer: `signer1` (guardian one / adoptive parent 1), `signer2`, `director`. */
export type SubsidySignatures = Partial<Record<'signer1' | 'signer2' | 'director', SubsidySignature>>;

/**
 * One guardianship assistance or adoption assistance agreement of a child (GAP1-33…1-41,
 * ADP3-23…3-32). The end date is the child's birthday at the end age (`finance.subsidy-parameters`),
 * moved by an approved extension (`extended_to`, before the maximum age). Signer one is guardian one
 * or adoptive parent 1, signer two the second guardian or parent (optional), and the director is the
 * agency director or designee.
 */
export const subsidyAgreement = financeSchema
  .table(
    'subsidy_agreement',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      /** guardianship | adoption (code table `subsidy-program`). */
      program: text('program').notNull(),
      /** Code value (`subsidy-agreement-type`), one of the program's types; required to send. */
      agreementType: text('agreement_type'),
      /** The permanency plan the agreement belongs to (casework; no foreign key across modules). */
      permanencyPlanId: uuid('permanency_plan_id'),
      /** Guardianship: the custody and guardianship order date; adoption: the first payment day. */
      startOn: date('start_on'),
      /** The child's birthday at the end age (18), set from the date of birth. */
      endOn: date('end_on'),
      /** An approved extension's end (before the maximum age, 21); payments stop after it. */
      extendedTo: date('extended_to'),
      provider1RefId: uuid('provider1_ref_id').references(() => providerRef.id),
      provider2RefId: uuid('provider2_ref_id').references(() => providerRef.id),
      /** Adoption: "Single Parent Adoption Check". */
      singleParent: boolean('single_parent').notNull().default(false),
      signer1SignedOn: date('signer1_signed_on'),
      signer2SignedOn: date('signer2_signed_on'),
      directorSignedOn: date('director_signed_on'),
      signatures: jsonb('signatures').$type<SubsidySignatures>().notNull().default({}),
      signedDocumentUploaded: boolean('signed_document_uploaded').notNull().default(false),
      /** Guardianship finalization checklist answers, by question key (form of increment 274). */
      checklistAnswers: jsonb('checklist_answers').$type<Record<string, unknown>>().notNull().default({}),
      checklistFormKey: text('checklist_form_key'),
      checklistFormVersion: integer('checklist_form_version'),
      /** Adoption: under appeal, offered, offer accepted on (ADP3-24). */
      underAppeal: boolean('under_appeal').notNull().default(false),
      offered: boolean('offered').notNull().default(false),
      offerAcceptedOn: date('offer_accepted_on'),
      /** Adoption: "would only be able to adopt if a subsidy is paid" (null = not answered). */
      onlyIfSubsidyPaid: boolean('only_if_subsidy_paid'),
      medicalOnly: boolean('medical_only').notNull().default(false),
      /** Adoption: child placed from / by (code values). */
      placedFrom: text('placed_from'),
      placedBy: text('placed_by'),
      comments: text('comments'),
      /** Case document ids attached to the agreement (documents module). */
      documents: jsonb('documents').$type<string[]>().notNull().default([]),
      /** The IV-E guardianship or adoption assistance determination the funding is taken from (Q8). */
      iveDeterminationId: uuid('ive_determination_id'),
      /** The case the agreement was made in when it later moves to the adoption case (increment 283). */
      originCaseId: uuid('origin_case_id'),
      /** incomplete | review | approved | denied | ended (workflow finance.subsidy-agreement). */
      status: text('status').notNull(),
      ...subsidyDecisionColumns,
      endedOn: date('ended_on'),
      /** Code value (`subsidy-end-reason`). */
      endReason: text('end_reason'),
    },
    (t) => [
      check('subsidy_agreement_program_check', sql`${t.program} in ('guardianship', 'adoption')`),
      check(
        'subsidy_agreement_status_check',
        sql`${t.status} in ('incomplete', 'review', 'approved', 'denied', 'ended')`,
      ),
      check(
        'subsidy_agreement_dates_check',
        sql`${t.endOn} IS NULL OR ${t.startOn} IS NULL OR ${t.endOn} >= ${t.startOn}`,
      ),
      check(
        'subsidy_agreement_extension_check',
        sql`${t.extendedTo} IS NULL OR ${t.endOn} IS NULL OR ${t.extendedTo} > ${t.endOn}`,
      ),
      // One open agreement per child and program (a denied or ended one does not count).
      uniqueIndex('subsidy_agreement_open_uq')
        .on(t.agencyId, t.childPersonId, t.program)
        .where(sql`${t.status} in ('incomplete', 'review', 'approved')`),
      index('subsidy_agreement_case_idx').on(t.caseId),
      tenantIsolation('subsidy_agreement'),
    ],
  )
  .enableRLS();

/**
 * One rate period of an agreement (GAP3-10…3-16, ADP3-35…3-42): the monthly amount paid from the
 * begin date to the end date (at most `rate-max-days`, 365). The approval date is the decision date
 * (D6). `approved_end_on` holds the end in force once approved; ending a period early sets a new
 * `end_on` and sends it back to review while the approved end keeps paying.
 */
export const subsidyRatePeriod = financeSchema
  .table(
    'subsidy_rate_period',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      agreementId: uuid('agreement_id')
        .notNull()
        .references(() => subsidyAgreement.id),
      /** The payee (the guardian's or adoptive parent's provider record). */
      providerRefId: uuid('provider_ref_id').references(() => providerRef.id),
      /** Code value (`subsidy-rate-type`); optional (GAP3-11). */
      rateType: text('rate_type'),
      transactionOn: date('transaction_on'),
      beginOn: date('begin_on').notNull(),
      endOn: date('end_on').notNull(),
      approvedEndOn: date('approved_end_on'),
      monthlyCents: integer('monthly_cents').notNull(),
      negotiatedOn: date('negotiated_on'),
      /** The decision date of the first approval (D6). */
      approvalOn: date('approval_on'),
      /** "Rate override": the amount is above the cap and was allowed (adoption, state office). */
      rateOverride: boolean('rate_override').notNull().default(false),
      /** The cap in force when the period was sent (`finance.subsidy-rate-cap`), for the record. */
      capCents: integer('cap_cents'),
      capRuleVersion: integer('cap_rule_version'),
      /** Adoption: state-office approval of an amount above the cap, and its date. */
      stateOfficeApproved: boolean('state_office_approved'),
      stateOfficeApprovedOn: date('state_office_approved_on'),
      specialNeeds: boolean('special_needs'),
      /** Code value (`subsidy-special-needs-basis`). */
      specialNeedsBasis: text('special_needs_basis'),
      relationship: text('relationship'),
      notes: text('notes'),
      /** incomplete | review | approved | denied (workflow finance.subsidy-rate). */
      status: text('status').notNull(),
      ...subsidyDecisionColumns,
    },
    (t) => [
      check('subsidy_rate_period_status_check', sql`${t.status} in ${SUBSIDY_STATUS}`),
      check('subsidy_rate_period_dates_check', sql`${t.endOn} >= ${t.beginOn}`),
      check(
        'subsidy_rate_period_approved_end_check',
        sql`${t.approvedEndOn} IS NULL OR ${t.approvedEndOn} >= ${t.beginOn}`,
      ),
      check('subsidy_rate_period_amount_check', sql`${t.monthlyCents} > 0`),
      index('subsidy_rate_period_agreement_idx').on(t.agreementId, t.beginOn),
      tenantIsolation('subsidy_rate_period'),
    ],
  )
  .enableRLS();
