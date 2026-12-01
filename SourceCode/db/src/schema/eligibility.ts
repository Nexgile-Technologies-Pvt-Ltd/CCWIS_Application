import { date, integer, jsonb, pgSchema, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { removalEpisode, serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { person } from './person.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `eligibility` (data model §2.11 ive_determination; FD 11; increment 13): the Title IV-E
 * foster care initial determination for a removal episode. Components and the outcome are stored
 * with the rule versions that produced them (ADR-005), so a determination can be explained later.
 */
export const eligibilitySchema = pgSchema('eligibility');

export const iveDetermination = eligibilitySchema
  .table(
    'ive_determination',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      removalEpisodeId: uuid('removal_episode_id')
        .notNull()
        .references(() => removalEpisode.id),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      /** foster-care (adoption and guardianship assistance come later). */
      type: text('type').notNull(),
      /** 0 = initial determination; 1, 2, … = annual redeterminations (FD 11). */
      periodNo: integer('period_no').notNull().default(0),
      periodStart: date('period_start'),
      periodEnd: date('period_end'),
      /** to-be-assigned | in-progress | submitted | returned | approved */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      specialistId: uuid('specialist_id'),
      supervisorId: uuid('supervisor_id'),
      worksheetResponseId: uuid('worksheet_response_id'),
      /** Code value (ive-outcome): eligible-reimbursable, eligible-non-reimbursable, ineligible, incomplete. */
      outcome: text('outcome'),
      /** [{ key, label, result: pass | fail | missing, reason }] as evaluated. */
      components: jsonb('components'),
      /** Decision tables and versions used, e.g. ive.foster-care-outcome@v1. */
      ruleRefs: text('rule_refs').array(),
      determinedAt: timestamp('determined_at', { withTimezone: true }),
      narrative: text('narrative'),
      /**
       * Increment 78 (Q13-2): the date the voluntary placement agreement was signed, recorded by the
       * specialist when `ive.settings` voluntary-from is `agreement`.
       */
      vpaSignedOn: date('vpa_signed_on'),
      /** Increment 78 (Q15-2): the extended foster care condition a youth 18+ meets (code table ive-extension-condition). */
      extensionCondition: text('extension_condition'),
      /**
       * Increment 160: the removal home's members and incomes for the deemed income calculation
       * (model2.json ive-fc-ws-afdc assistance unit; 45 CFR 233.20(a)(3) as of July 16, 1996).
       */
      household: jsonb('household'),
      /** Increment 160: the deemed income result with its explanation trace and rule versions. */
      deemedIncome: jsonb('deemed_income'),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
      /** Increment 170: the outcome rule that matched and its citation ({ rule, citation }). */
      outcomeBasis: jsonb('outcome_basis'),
      /**
       * Increment 170 (FD 11 img17, img15): the specialist's signature (PNG data URL from the pad)
       * and date when sending, and the IV-E supervisor's when approving.
       */
      specialistSignature: text('specialist_signature'),
      specialistSignedOn: date('specialist_signed_on'),
      supervisorSignature: text('supervisor_signature'),
      supervisorSignedOn: date('supervisor_signed_on'),
      /**
       * Increment 188 (IVE-FC-33, S3-MX r12–14 "Period + Final ER"): the claimability of each month
       * of the determination's period, [{ month: YYYY-MM, claimable, outcome, reason }]. A court
       * finding made after the removal month makes the months before it not reimbursable.
       */
      claimMonths: jsonb('claim_months'),
    },
    (t) => [
      uniqueIndex('ive_determination_removal_period_uq').on(t.removalEpisodeId, t.type, t.periodNo),
      tenantIsolation('ive_determination'),
    ],
  )
  .enableRLS();

/**
 * Increment 171 (CJAMS FD 12, FD 13; 42 U.S.C. 673, 673(d)): Title IV-E adoption assistance and
 * guardianship assistance determinations. `kind` aca (the Applicable Child Assessment the case worker
 * sends and the specialist decides), initial (the eligibility worksheet) or redetermination (18–21,
 * `period_no` 1, 2, …). The child is the case's child (for an adoption after break the link, the new
 * identity); `bio_*` name the birth case and child the facts are inherited from.
 */
export const assistanceDetermination = eligibilitySchema
  .table(
    'assistance_determination',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      bioCaseId: uuid('bio_case_id').references(() => serviceCase.id),
      bioChildPersonId: uuid('bio_child_person_id').references(() => person.id),
      /** adoption | guardianship */
      program: text('program').notNull(),
      /** aca | initial | redetermination */
      kind: text('kind').notNull(),
      periodNo: integer('period_no').notNull().default(0),
      periodStart: date('period_start'),
      periodEnd: date('period_end'),
      /** to-be-assigned | in-progress | submitted | returned | approved */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      specialistId: uuid('specialist_id'),
      supervisorId: uuid('supervisor_id'),
      /** The case worker's Applicable Child Assessment (form ive.aca), signature and date. */
      acaResponseId: uuid('aca_response_id'),
      caseworkerSignature: text('caseworker_signature'),
      caseworkerSignedOn: date('caseworker_signed_on'),
      /** Increment 183 (mapping rows 375–378): the case worker's Resubmission of Request. */
      resubmittedBy: uuid('resubmitted_by'),
      resubmissionSignature: text('resubmission_signature'),
      resubmissionSignedOn: date('resubmission_signed_on'),
      worksheetResponseId: uuid('worksheet_response_id'),
      /** ive-outcome, or for an ACA ive-aca-status (applicable | non-applicable | incomplete). */
      outcome: text('outcome'),
      components: jsonb('components'),
      ruleRefs: text('rule_refs').array(),
      outcomeBasis: jsonb('outcome_basis'),
      determinedAt: timestamp('determined_at', { withTimezone: true }),
      narrative: text('narrative'),
      specialistSignature: text('specialist_signature'),
      specialistSignedOn: date('specialist_signed_on'),
      supervisorSignature: text('supervisor_signature'),
      supervisorSignedOn: date('supervisor_signed_on'),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
    },
    (t) => [
      uniqueIndex('assistance_determination_uq').on(t.caseId, t.childPersonId, t.program, t.kind, t.periodNo),
      tenantIsolation('assistance_determination'),
    ],
  )
  .enableRLS();
