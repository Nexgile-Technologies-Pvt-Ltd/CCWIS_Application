import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { softDelete, standardColumns } from './columns.js';
import { person } from './person.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `casework`: the ongoing service case (in-home services, request for services) and its
 * service plan (data model §2.6). Plan versions go through workflow.approval_request; a case keeps
 * the workflow version it started on (ADR-004).
 */
export const caseworkSchema = pgSchema('casework');

export const serviceCase = caseworkSchema
  .table(
    'service_case',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseNumber: text('case_number').notNull(),
      /** The report that opened the case, when it came through intake. */
      reportId: uuid('report_id'),
      status: text('status').notNull(),
      /** Input of casework.case-config (in-home, child-protection). */
      caseType: text('case_type').notNull().default('in-home'),
      workflowKey: text('workflow_key').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      /** Code values (program-area, sub-program-area); set by configuration on opening. */
      programArea: text('program_area').notNull(),
      subProgramArea: text('sub_program_area'),
      /** The family worker; empty while the case is "to be assigned" (it sits with the supervisor). */
      familyWorkerId: uuid('family_worker_id'),
      supervisorId: uuid('supervisor_id').notNull(),
      openedAt: timestamp('opened_at', { withTimezone: true }).notNull(),
      serviceStartOn: date('service_start_on'),
      /**
       * Increment 283 (ADP4-35): the day the case is planned to end. An adoption case created by break
       * the link ends on the child's 18th birthday; other cases leave it empty.
       */
      plannedEndOn: date('planned_end_on'),
      closedAt: timestamp('closed_at', { withTimezone: true }),
      /** Sealed after an adoption broke the link (increment 29): readable only with casework.sealed.read. */
      sealedAt: timestamp('sealed_at', { withTimezone: true }),
      closureNote: text('closure_note'),
      /** The case's own county, recorded by the supervisor when `casework.case-county` source is `case` (Q63-1). */
      county: text('county'),
      /** Increment 133 (F1): the team the record belongs to (the assigned worker's home unit). */
      orgUnitId: uuid('org_unit_id'),
      /** Closure record (form response) checked before a closure request. */
      closureResponseId: uuid('closure_response_id'),
      /** Increment 93 (CJAMS closure Status/Decision): closure-decision code. */
      closureDecision: text('closure_decision'),
      reopenCount: integer('reopen_count').notNull().default(0),
      /** Increment 178 (Case Connect, FD 16): reports connected to this existing case besides its own. */
      connectedReportIds: uuid('connected_report_ids').array().notNull().default([]),
    },
    (t) => [
      uniqueIndex('service_case_number_uq').on(t.agencyId, t.caseNumber),
      tenantIsolation('service_case'),
    ],
  )
  .enableRLS();

/** Columns every case-owned record carries: the agency and the service case. */
export const owned = () => ({
  ...standardColumns,
  agencyId: agencyIdColumn().references(() => agency.id),
  caseId: uuid('case_id')
    .notNull()
    .references(() => serviceCase.id),
});

/** One row per plan version; only one version per case is in progress at a time (FD 03). */
export const servicePlan = caseworkSchema
  .table(
    'service_plan',
    {
      ...owned(),
      versionNo: integer('version_no').notNull(),
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      /** Candidacy determination (form response); each version needs its own (FD 03). */
      candidacyResponseId: uuid('candidacy_response_id'),
      submittedBy: uuid('submitted_by'),
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
      decisionNote: text('decision_note'),
      /** Increment 92 (CJAMS Add Service Plan): the plan's name and period. */
      name: text('name'),
      startOn: date('start_on'),
      endOn: date('end_on'),
      /** Increment 151 (CJAMS Version generation filters): the persons benefiting from this version. */
      beneficiaryPersonIds: uuid('beneficiary_person_ids').array().notNull().default([]),
      /** Increment 151 (CJAMS versions grid): a draft version the worker deleted. */
      ...softDelete,
      /**
       * Increment 236 (B12 plans grid, Q-A12): the service plan this version belongs to. A case holds
       * several plans, each with its versions. Versions from before 236 hold the case id (one plan).
       */
      seriesId: uuid('series_id'),
      /** Increment 236 (B12 Version generation filters): Restricted / UnRestricted. */
      restricted: boolean('restricted').notNull().default(false),
    },
    (t) => [
      uniqueIndex('service_plan_version_uq').on(t.caseId, t.versionNo),
      index('service_plan_series_idx').on(t.caseId, t.seriesId),
      tenantIsolation('service_plan'),
    ],
  )
  .enableRLS();

/**
 * A removal from home and the out-of-home episode it starts (data model §2.7, FD 15). AFCARS
 * episode elements are derived from these columns through code-value mappings (ADR-006).
 */
export const removalEpisode = caseworkSchema
  .table(
    'removal_episode',
    {
      ...owned(),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      episodeNo: integer('episode_no').notNull(),
      /** draft | submitted | in-care (approved) | returned | exit-requested | ended */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      removedAt: timestamp('removed_at', { withTimezone: true }).notNull(),
      /** Code values: removal-manner, removal-reason (AFCARS, several), caretaker-structure, legal-custody. */
      manner: text('manner').notNull(),
      reasons: text('reasons').array().notNull(),
      /** Optional since increment 176 (CJAMS Family Structure, MAP r131: not required). */
      caretakerStructure: text('caretaker_structure'),
      legalCustody: text('legal_custody').notNull(),
      circumstances: text('circumstances').notNull(),
      /** Shelter care hearing (Q8-3): date and the three findings; full hearings come with Court. */
      shelterHearingOn: date('shelter_hearing_on'),
      contraryToWelfare: boolean('contrary_to_welfare'),
      removalNecessary: boolean('removal_necessary'),
      reasonableEfforts: boolean('reasonable_efforts'),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
      exitAt: timestamp('exit_at', { withTimezone: true }),
      /** When the exit was entered: the AFCARS exit transaction date (45 CFR 1355.44(g)(2); increment 31). */
      exitRecordedAt: timestamp('exit_recorded_at', { withTimezone: true }),
      /** Code value (discharge-reason, AFCARS). */
      exitReason: text('exit_reason'),
      exitNote: text('exit_note'),
      /** Why the removal went ahead without an unsafe safety decision (Q8-4). */
      noUnsafeReason: text('no_unsafe_reason'),
      /**
       * AFCARS removal facts (45 CFR 1355.44(d)(3), (d)(5), (d)(6); increment 34): environment at
       * removal (code removal-environment); sex trafficking before care and while in care (yes | no)
       * with the dates the agency reported it to law enforcement.
       */
      environmentAtRemoval: text('environment_at_removal'),
      traffickingBefore: text('trafficking_before'),
      traffickingBeforeReportedOn: date('trafficking_before_reported_on'),
      traffickingInCare: text('trafficking_in_care'),
      traffickingInCareReportDates: date('trafficking_in_care_report_dates').array().notNull().default([]),
      /** Code value (transfer-agency) when the exit reason is a transfer (1355.44(g)(4)). */
      exitTransferAgency: text('exit_transfer_agency'),
      /** The child's placement needs (form casework.placement-needs; increment 23). */
      needsResponseId: uuid('needs_response_id'),
      /**
       * Increment 176 (CJAMS Child Removal, FD 15, MAP r132-214): each circumstance answered Applies or
       * Does not Apply (reasons keeps the applying ones for AFCARS (d)(4)); the caregivers the child was
       * removed from (persons) and the rest of the form: placed on entry, addresses, efforts and
       * factors, justification, disability answers, shelter authorization.
       */
      circumstanceAnswers: jsonb('circumstance_answers')
        .$type<Record<string, string>>()
        .notNull()
        .default({}),
      removedFromPrimaryPersonId: uuid('removed_from_primary_person_id'),
      removedFromSecondaryPersonId: uuid('removed_from_secondary_person_id'),
      cjams: jsonb('cjams').$type<Record<string, unknown>>().notNull().default({}),
    },
    (t) => [
      uniqueIndex('removal_episode_child_no_uq').on(t.caseId, t.childPersonId, t.episodeNo),
      tenantIsolation('removal_episode'),
    ],
  )
  .enableRLS();

/** A placement within an episode, with a provider (data model §2.7; one at a time per child). */
export const placement = caseworkSchema
  .table(
    'placement',
    {
      ...owned(),
      episodeId: uuid('episode_id')
        .notNull()
        .references(() => removalEpisode.id),
      providerRefId: uuid('provider_ref_id').notNull(),
      /** Code value (placement-setting, AFCARS). */
      setting: text('setting').notNull(),
      startAt: timestamp('start_at', { withTimezone: true }).notNull(),
      endAt: timestamp('end_at', { withTimezone: true }),
      endReason: text('end_reason'),
      /** Required when the setting is not a kin home (least restrictive setting, FD 15). */
      justification: text('justification'),
      /** Why the supervisor should approve a provider that is not eligible (increment 23, FR4.158). */
      exceptionReason: text('exception_reason'),
      /** AFCARS 1355.44(e)(5)–(e)(6): code value (placement-location) and the state or country. */
      location: text('location'),
      jurisdiction: text('jurisdiction'),
      /** submitted | approved | returned | ended */
      status: text('status').notNull(),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
      /**
       * Increment 176 (CJAMS Add Provider, Placement Exit, Edit and Void): the referral, response,
       * structure, relationship and luggage answers; a pending exit, edit (revision) or void the
       * supervisor decides; the approved exit's type and reason. status adds declined | voided.
       */
      details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
      pendingAction: text('pending_action'),
      revision: jsonb('revision').$type<Record<string, unknown>>(),
      exitAt: timestamp('exit_at', { withTimezone: true }),
      exitType: text('exit_type'),
      exitReason: text('exit_reason'),
      exitComments: text('exit_comments'),
      voidReason: text('void_reason'),
    },
    () => [tenantIsolation('placement')],
  )
  .enableRLS();

/**
 * Where a child lives besides the paid placement (data model §2.7, FD 15): a runaway, a hospital stay,
 * a parent's home, college. Increment 176: also without a removal; overlaps by type family.
 */
export const livingArrangement = caseworkSchema
  .table(
    'living_arrangement',
    {
      ...owned(),
      /** Increment 176 (FD 15 ¶207): empty when the child is not in care (no removal). */
      episodeId: uuid('episode_id').references(() => removalEpisode.id),
      childPersonId: uuid('child_person_id').references(() => person.id),
      /** Code value (living-arrangement-type). */
      type: text('type').notNull(),
      startAt: timestamp('start_at', { withTimezone: true }).notNull(),
      endAt: timestamp('end_at', { withTimezone: true }),
      note: text('note'),
      /** Missing-child report to law enforcement and the national clearinghouse (runaway). */
      reportedAt: timestamp('reported_at', { withTimezone: true }),
      reportReference: text('report_reference'),
      /** The child's health record this stay created (hospital; increment 20), owned by the person module. */
      healthRecordId: uuid('health_record_id'),
      /** active | submitted (waiting for the supervisor) | returned (increment 27, Q20-1) */
      status: text('status').notNull().default('active'),
      decisionNote: text('decision_note'),
      /** Increment 176 (CJAMS Living Arrangement, MAP r216-260): caregivers, contact, luggage, hospitalization. */
      primaryCaregiverPersonId: uuid('primary_caregiver_person_id'),
      secondaryCaregiverPersonId: uuid('secondary_caregiver_person_id'),
      details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    },
    () => [tenantIsolation('living_arrangement')],
  )
  .enableRLS();

/**
 * A child's permanency plan (FD 07 §1, FD 15; increment 12): primary and concurrent goals, approved
 * by the supervisor, reviewed every 180 days, ended when achieved or replaced. Versioned per child.
 */
export const permanencyPlan = caseworkSchema
  .table(
    'permanency_plan',
    {
      ...owned(),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      versionNo: integer('version_no').notNull(),
      /** draft | submitted | approved | returned | superseded | ended */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      /** Code values (permanency-goal). */
      primaryGoal: text('primary_goal').notNull(),
      concurrentGoal: text('concurrent_goal'),
      goalSetOn: date('goal_set_on').notNull(),
      targetOn: date('target_on'),
      /** Why goals higher in the order of preference were ruled out (FD 07 §1). */
      justification: text('justification'),
      /**
       * Why no termination of parental rights petition is filed once the child reaches 15 of 22 months
       * (42 U.S.C. 675(5)(E)(i)–(iii); decision Q26-2): code value (tpr-exception) and its reason.
       */
      tprException: text('tpr_exception'),
      tprExceptionReason: text('tpr_exception_reason'),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
      lastReviewedOn: date('last_reviewed_on'),
      endedOn: date('ended_on'),
      /** Code value (permanency-end-reason). */
      endReason: text('end_reason'),
      /** Increment 178 (CJAMS Permanency Plan): the concurrent goal's own date, comments, achieved date, questions. */
      concurrentSetOn: date('concurrent_set_on'),
      primaryComments: text('primary_comments'),
      concurrentComments: text('concurrent_comments'),
      achievedOn: date('achieved_on'),
      questionsResponseId: uuid('questions_response_id'),
      /**
       * Increment 235 (spec part B, B10): Parent 1 Name* and Parent 2 Name, persons of the case;
       * the TPR status and dates are read from the court's parental rights for these two.
       */
      parent1PersonId: uuid('parent1_person_id').references(() => person.id),
      parent2PersonId: uuid('parent2_person_id').references(() => person.id),
    },
    (t) => [
      uniqueIndex('permanency_plan_child_version_uq').on(t.caseId, t.childPersonId, t.versionNo),
      tenantIsolation('permanency_plan'),
    ],
  )
  .enableRLS();

/** A periodic review of a permanency plan ("plan remains the same", FD 15). */
export const permanencyReview = caseworkSchema
  .table(
    'permanency_review',
    {
      ...owned(),
      planId: uuid('plan_id')
        .notNull()
        .references(() => permanencyPlan.id),
      reviewedOn: date('reviewed_on').notNull(),
      remainsAppropriate: boolean('remains_appropriate').notNull(),
      progress: text('progress').notNull(),
      barriers: text('barriers'),
      /** The configured review form's answers (casework.permanency-review; increment 26, Q12-2). */
      responseId: uuid('response_id'),
      /**
       * Increment 235 (B10 review history): the supervisor step. recorded (before 235, no
       * supervisor step) | submitted | approved | returned (shown as Rejected).
       */
      status: text('status').notNull().default('recorded'),
      workflowVersion: integer('workflow_version'),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
      decisionNote: text('decision_note'),
    },
    () => [tenantIsolation('permanency_review')],
  )
  .enableRLS();

/**
 * Plan of Safe Care for a substance-exposed newborn (CAPTA; FD SEN case; MN FR10; increment 17):
 * the PADS screening of the caregiver and the plan itself are configurable forms; the supervisor
 * approves. One approved plan per child at a time (FR10.63).
 */
export const safeCarePlan = caseworkSchema
  .table(
    'safe_care_plan',
    {
      ...owned(),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      versionNo: integer('version_no').notNull(),
      /** draft | submitted | approved | returned | superseded */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      padsResponseId: uuid('pads_response_id'),
      planResponseId: uuid('plan_response_id'),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
    },
    (t) => [
      uniqueIndex('safe_care_plan_child_version_uq').on(t.caseId, t.childPersonId, t.versionNo),
      tenantIsolation('safe_care_plan'),
    ],
  )
  .enableRLS();

/**
 * Out-of-home placement plan (Minn. Stat. 260C.212 subd. 1; increment 28): a written plan per child
 * and removal, completed within the configured days of placement, prepared with the parents, signed
 * and, as appropriate, approved by the court. Its content is the configured form
 * casework.placement-plan; signatures are rows of placement_plan_signature.
 */
export const placementPlan = caseworkSchema
  .table(
    'placement_plan',
    {
      ...owned(),
      episodeId: uuid('episode_id')
        .notNull()
        .references(() => removalEpisode.id),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      versionNo: integer('version_no').notNull(),
      /** draft | completed | superseded */
      status: text('status').notNull(),
      responseId: uuid('response_id'),
      completedOn: date('completed_on'),
      courtApprovedOn: date('court_approved_on'),
    },
    (t) => [
      uniqueIndex('placement_plan_version_uq').on(t.episodeId, t.versionNo),
      tenantIsolation('placement_plan'),
    ],
  )
  .enableRLS();

/** Who signed a placement plan, or why they did not (parents, guardian ad litem, tribe, agency, child). */
export const placementPlanSignature = caseworkSchema
  .table(
    'placement_plan_signature',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      planId: uuid('plan_id')
        .notNull()
        .references(() => placementPlan.id),
      /** Code value (plan-signatory): parent, guardian-ad-litem, tribe, agency, child, foster-parent. */
      role: text('role').notNull(),
      name: text('name').notNull(),
      signedOn: date('signed_on'),
      notSignedReason: text('not_signed_reason'),
    },
    () => [tenantIsolation('placement_plan_signature')],
  )
  .enableRLS();
