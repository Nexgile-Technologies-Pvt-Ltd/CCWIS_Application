import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  integer,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { contactNoteColumns, softDelete, standardColumns } from './columns.js';
import { person } from './person.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `investigation`: the CPS investigation case and its work (data model §2.5).
 * Approval-bound items (assessments, overdue reasons, pathway changes, service connections,
 * completion) carry a status and go through workflow.approval_request.
 */
export const investigationSchema = pgSchema('investigation');

export const investigation = investigationSchema
  .table(
    'investigation',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseNumber: text('case_number').notNull(),
      reportId: uuid('report_id').notNull(),
      status: text('status').notNull(),
      workflowKey: text('workflow_key').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      pathway: text('pathway').notNull(),
      workerId: uuid('worker_id').notNull(),
      supervisorId: uuid('supervisor_id').notNull(),
      /** Increment 133 (F1): the team the record belongs to (the assigned worker's home unit). */
      orgUnitId: uuid('org_unit_id'),
      startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
      acceptedAt: timestamp('accepted_at', { withTimezone: true }),
      disposition: text('disposition'),
      delayedClosureReason: text('delayed_closure_reason'),
      completionNote: text('completion_note'),
      completedAt: timestamp('completed_at', { withTimezone: true }),
      cancelledReason: text('cancelled_reason'),
      appealWorkerId: uuid('appeal_worker_id'),
      expungementEligibleOn: date('expungement_eligible_on'),
      expungementRuleRef: text('expungement_rule_ref'),
      /** Code value (expungement-action) once the record is expunged: court order or retention ended. */
      expungementAction: text('expungement_action'),
      /** AR summary (form response), on the alternative-response pathway. */
      summaryResponseId: uuid('summary_response_id'),
      /** Increment 90 (CJAMS findings): the explanation narratives, a form response. */
      explanationsResponseId: uuid('explanations_response_id'),
      /** Increment 90 (CJAMS Status/Disposition): cps-recommendation code at completion. */
      recommendation: text('recommendation'),
      /** Increment 153 (CJAMS Status/Disposition "Status *"): cps-completion-status code. */
      completionStatus: text('completion_status'),
      /** Increment 100 (CJAMS overdue reason pop-up): how often the caseworker has skipped it. */
      overduePromptSkips: integer('overdue_prompt_skips').notNull().default(0),
    },
    (t) => [
      uniqueIndex('investigation_case_number_uq').on(t.agencyId, t.caseNumber),
      tenantIsolation('investigation'),
    ],
  )
  .enableRLS();

const owned = () => ({
  ...standardColumns,
  agencyId: agencyIdColumn().references(() => agency.id),
  investigationId: uuid('investigation_id')
    .notNull()
    .references(() => investigation.id),
});

export const investigationParticipant = investigationSchema
  .table(
    'participant',
    {
      ...owned(),
      ...softDelete,
      personId: uuid('person_id')
        .notNull()
        .references(() => person.id),
      roles: text('roles').array().notNull(),
      /** Increment 90 (CJAMS "all persons are confirmed"): the worker verified who this person is. */
      confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
      confirmedBy: uuid('confirmed_by'),
      /** Increment 143 (CJAMS Person Role): person-role code from the intake (null when not recorded). */
      personRole: text('person_role'),
    },
    () => [tenantIsolation('participant')],
  )
  .enableRLS();

export const contact = investigationSchema
  .table(
    'contact',
    {
      ...owned(),
      type: text('type').notNull(),
      occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
      location: text('location'),
      participantPersonIds: uuid('participant_person_ids').array().notNull(),
      childSeenAlone: boolean('child_seen_alone').notNull().default(false),
      narrative: text('narrative').notNull(),
      /** Increment 89 (CJAMS contact notes): purposes (contact-purpose), location (contact-location), end time,
       * initiated or received, completed, and who the contact is about. */
      purposes: text('purposes').array().notNull().default([]),
      locationCode: text('location_code'),
      endedAt: timestamp('ended_at', { withTimezone: true }),
      direction: text('direction'),
      completed: boolean('completed').notNull().default(true),
      subjectPersonIds: uuid('subject_person_ids').array().notNull().default([]),
      ...contactNoteColumns('cps'),
      /** Editable until this instant (24 h); later changes are addenda (prototype timer). */
      editableUntil: timestamp('editable_until', { withTimezone: true }).notNull(),
      addendumOf: uuid('addendum_of'),
    },
    () => [tenantIsolation('contact')],
  )
  .enableRLS();

export const assessment = investigationSchema
  .table(
    'assessment',
    {
      ...owned(),
      /** Code value: safety or risk (instrument chosen by configuration). */
      type: text('type').notNull(),
      childPersonId: uuid('child_person_id').references(() => person.id),
      formResponseId: uuid('form_response_id').notNull(),
      result: text('result'),
      /** draft | submitted | approved | returned (draft: increment 147). */
      status: text('status').notNull(),
      /**
       * Increment 147 (CJAMS SAFE-C child grid): every child the assessment covers; the completion
       * check counts each. `childPersonId` keeps the first, for readers from before.
       */
      childPersonIds: uuid('child_person_ids').array().notNull().default([]),
      /** Increment 147: when it was last sent to the supervisor (null for a draft). */
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      /** Increment 147: the supervisor it was routed to (null = any supervisor of the case). */
      routedTo: uuid('routed_to'),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
      /** Increment 147: the supervisor's comments, signature (PNG data URL) and reviewed date. */
      decisionNote: text('decision_note'),
      supervisorSignature: text('supervisor_signature'),
      reviewedOn: date('reviewed_on'),
      /** Increment 201 (A-8): the assessment this one was copied from (pre-filled). */
      copiedFrom: uuid('copied_from'),
      /** Increment 201 (A-18): the case documents attached from the form's documents checklist. */
      documentIds: uuid('document_ids').array().notNull().default([]),
      /** Increment 147: a draft the worker deleted. */
      ...softDelete,
    },
    (t) => [
      tenantIsolation('assessment'),
      check('assessment_status_check', sql`${t.status} in ('draft', 'submitted', 'approved', 'returned', 'completed')`),
    ],
  )
  .enableRLS();

export const allegationFinding = investigationSchema
  .table(
    'allegation_finding',
    {
      ...owned(),
      allegationId: uuid('allegation_id').notNull(),
      finding: text('finding').notNull(),
      rationale: text('rationale').notNull(),
      findingDate: date('finding_date').notNull(),
      /** Increment 90: the finding's elements (investigation.finding-form), a form response. */
      elementsResponseId: uuid('elements_response_id'),
      /**
       * Increment 172 (CJAMS SuperUserExpungement TC002): when this allegation's retention ends — the
       * report's received date plus the period of its maltreator's most serious finding. Null for a
       * record completed before increment 172 (the case's date applies).
       */
      expungementEligibleOn: date('expungement_eligible_on'),
      /** Increment 172: expunged (retention ended or maltreator removed): hidden from regular users. */
      expungedAt: timestamp('expunged_at', { withTimezone: true }),
    },
    (t) => [
      uniqueIndex('allegation_finding_uq').on(t.investigationId, t.allegationId),
      tenantIsolation('allegation_finding'),
    ],
  )
  .enableRLS();

/** Requests that need a supervisor: overdue reasons, pathway changes, service-case connections. */
export const caseRequest = investigationSchema
  .table(
    'case_request',
    {
      ...owned(),
      /** overdue-reason | pathway-change | service-connection */
      kind: text('kind').notNull(),
      status: text('status').notNull(),
      reasonCode: text('reason_code'),
      note: text('note').notNull(),
      fromValue: text('from_value'),
      toValue: text('to_value'),
    },
    () => [tenantIsolation('case_request')],
  )
  .enableRLS();

export const appeal = investigationSchema
  .table(
    'appeal',
    {
      ...owned(),
      status: text('status').notNull(),
      appellant: text('appellant').notNull(),
      receivedOn: date('received_on').notNull(),
      grounds: text('grounds').notNull(),
      decision: text('decision'),
      decisionNote: text('decision_note'),
      expungementAction: text('expungement_action'),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
    },
    () => [tenantIsolation('appeal')],
  )
  .enableRLS();

/**
 * Increment 172 (CJAMS "Appeal | Finalize" and EXPUNGEMENT per victim / maltreatment type / alleged
 * maltreator; CJAMS table `investigationallegationmaltreators`): one row per allegation of a completed
 * investigation once it is appealed, finalized or expunged. The intake allegation stays as reported;
 * an unnamed person card replaces the named maltreator here (FD01 "Manual Expungement").
 */
export const allegationAppeal = investigationSchema
  .table(
    'allegation_appeal',
    {
      ...owned(),
      /** The intake allegation (intake.allegation id). */
      allegationId: uuid('allegation_id').notNull(),
      /** The finding when the investigation was completed (CJAMS "Investigation Findings"). */
      investigationFinding: text('investigation_finding').notNull(),
      /** The finding the last stage decision gave (CJAMS "Appealed Findings"). */
      appealedFinding: text('appealed_finding'),
      /** The finding a manual expungement set (CJAMS "Modified Findings"). */
      modifiedFinding: text('modified_finding'),
      /** CJAMS "Finalized" pop-up: Final Finding, Finalized Date, Worker Comments, Save or Approve. */
      finalFinding: text('final_finding'),
      finalizedOn: date('finalized_on'),
      finalizeComment: text('finalize_comment'),
      /** appeal-finalize-status code: saved | approved (CJAMS "Approval Status"). */
      finalizeStatus: text('finalize_status'),
      finalizedBy: uuid('finalized_by'),
      /** The named alleged maltreator before an unnamed person card replaced them. */
      originalMaltreatorPersonId: uuid('original_maltreator_person_id').references(() => person.id),
      /** The unnamed person card that now stands as the alleged maltreator. */
      unnamedPersonId: uuid('unnamed_person_id').references(() => person.id),
      maltreatorRemoved: boolean('maltreator_removed').notNull().default(false),
      /** expungement-action code chosen for this allegation (court order). */
      expungementAction: text('expungement_action'),
      doNotExpunge: boolean('do_not_expunge').notNull().default(false),
      manualExpungementComplete: boolean('manual_expungement_complete').notNull().default(false),
      /** CJAMS "Result of law enforcement navigation" and "Investigation Narrative". */
      lawEnforcementResult: text('law_enforcement_result'),
      expungementNarrative: text('expungement_narrative'),
    },
    (t) => [
      uniqueIndex('allegation_appeal_uq').on(t.agencyId, t.allegationId),
      tenantIsolation('allegation_appeal'),
    ],
  )
  .enableRLS();

/** Increment 172: one stage of an allegation's appeal (code table appeal-stage), its form and decision. */
export const appealStage = investigationSchema
  .table(
    'appeal_stage',
    {
      ...owned(),
      allegationAppealId: uuid('allegation_appeal_id')
        .notNull()
        .references(() => allegationAppeal.id),
      /** appeal-stage code. */
      stage: text('stage').notNull(),
      formResponseId: uuid('form_response_id').notNull(),
      /** appeal-stage-decision code (the stage form's decision field), when decided. */
      decision: text('decision'),
    },
    (t) => [
      uniqueIndex('appeal_stage_uq').on(t.allegationAppealId, t.stage),
      tenantIsolation('appeal_stage'),
    ],
  )
  .enableRLS();

/**
 * Increment 89 (CJAMS "Maltreatment allegation" tab): what the investigation learns about each
 * reported allegation — incident period and time, location, injuries and characteristics, provider
 * involvement and whether it contributed to a fatality. The intake allegation stays as reported.
 */
export const allegationDetail = investigationSchema
  .table(
    'allegation_detail',
    {
      ...owned(),
      /** The intake allegation (intake.allegation id). */
      allegationId: uuid('allegation_id').notNull(),
      notApplicable: boolean('not_applicable').notNull().default(false),
      location: text('location'),
      otherJurisdiction: boolean('other_jurisdiction').notNull().default(false),
      incidentStart: date('incident_start'),
      incidentEnd: date('incident_end'),
      incidentTime: text('incident_time'),
      approximate: boolean('approximate').notNull().default(false),
      /** Increment 153: CJAMS lists (code keys): injury-area, maltreatment-characteristic, injury-characteristic. */
      injuryAreas: text('injury_areas').array().notNull().default([]),
      maltreatmentCharacteristics: text('maltreatment_characteristics').array().notNull().default([]),
      injuryCharacteristics: text('injury_characteristics').array().notNull().default([]),
      /** Increment 153: CJAMS "Injury Characteristics Comments". */
      injuryComment: text('injury_comment'),
      characteristicsComment: text('characteristics_comment'),
      providerInvolved: boolean('provider_involved').notNull().default(false),
      fatalityContributing: boolean('fatality_contributing').notNull().default(false),
      /**
       * Increment 153 (CJAMS findings panel): this allegation's explanation narratives
       * (cps-ir.findings-explanations), a form response; replaced on each save.
       */
      explanationsResponseId: uuid('explanations_response_id'),
    },
    (t) => [
      uniqueIndex('allegation_detail_uq').on(t.agencyId, t.allegationId),
      tenantIsolation('allegation_detail'),
    ],
  )
  .enableRLS();

/**
 * Increment 101 (finding notices): a letter prepared after the investigation is completed — to a
 * maltreator about the finding and their appeal rights, or to a mandated reporter — and when and
 * how it was sent. The text is the template at the time it was prepared, with the facts filled in.
 */
export const findingNotice = investigationSchema
  .table(
    'finding_notice',
    {
      ...owned(),
      /** maltreator | mandated-reporter */
      recipientType: text('recipient_type').notNull(),
      /** The person, for a maltreator; null for the reporter (named on the report). */
      personId: uuid('person_id').references(() => person.id),
      recipientName: text('recipient_name').notNull(),
      /** investigation.notice-templates key. */
      template: text('template').notNull(),
      title: text('title').notNull(),
      body: text('body').notNull(),
      appealBy: date('appeal_by'),
      preparedAt: timestamp('prepared_at', { withTimezone: true }).notNull(),
      sentOn: date('sent_on'),
      /** finding-notice-method code. */
      method: text('method'),
    },
    (t) => [
      uniqueIndex('finding_notice_uq').on(t.investigationId, t.recipientType, t.recipientName, t.template),
      tenantIsolation('finding_notice'),
    ],
  )
  .enableRLS();
