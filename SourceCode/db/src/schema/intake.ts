import {
  jsonb,
  boolean,
  date,
  integer,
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
 * Module `intake`: report, participants, allegations and the screening decision (data model §2.4).
 * `status` values come from the report's workflow definition, bound by `workflow_version` (DM5).
 */
export const intakeSchema = pgSchema('intake');

export const report = intakeSchema
  .table(
    'report',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      reportNumber: text('report_number').notNull(),
      status: text('status').notNull(),
      workflowKey: text('workflow_key').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
      channel: text('channel').notNull(),
      /** Code value (intake-purpose): routes the report to its workflow via intake.report-workflow. */
      purpose: text('purpose').notNull().default('cps'),
      /** Details form response for purposes that have one (information and referral). */
      detailsResponseId: uuid('details_response_id'),
      /** Increment 85: the SDM screening response (intake.report-workflow screeningForm). */
      sdmResponseId: uuid('sdm_response_id'),
      reporterName: text('reporter_name'),
      reporterRelationship: text('reporter_relationship'),
      reporterMandated: boolean('reporter_mandated').notNull().default(false),
      /** Increment 87 (CJAMS reporter details): role code (reporter-role, NCANDS report source). */
      reporterRole: text('reporter_role'),
      /** Name parts, organisation, phone, e-mail and address of the reporter (structured). */
      reporterDetails: jsonb('reporter_details'),
      /** CJAMS "Unknown reporter": name and role are then not needed. */
      reporterUnknown: boolean('reporter_unknown').notNull().default(false),
      /** CJAMS "Acknowledgement letter" to the reporter (checked by default). */
      acknowledgementLetter: boolean('acknowledgement_letter').notNull().default(true),
      /** CJAMS "Approximate date" for the incident date. */
      incidentDateApproximate: boolean('incident_date_approximate').notNull().default(false),
      /** CJAMS Restricted/Unrestricted: a sensitive intake (shown as a badge). */
      restricted: boolean('restricted').notNull().default(false),
      anonymous: boolean('anonymous').notNull().default(false),
      incidentDate: date('incident_date'),
      incidentLocation: text('incident_location'),
      /** CPS-012 (client defects 2026-11): the street address where the alleged incident happened. */
      incidentAddress: text('incident_address'),
      county: text('county'),
      /** Increment 133 (F1): the team the record belongs to (the assigned worker's home unit). */
      orgUnitId: uuid('org_unit_id'),
      narrative: text('narrative'),
      /**
       * Increment 148 (CJAMS NARRATIVE rich text): the narrative with its formatting (bold, italic,
       * underline, strike, two heading levels), sanitised by the API; `narrative` keeps the plain text.
       */
      narrativeHtml: text('narrative_html'),
      /** CJAMS "Narrative last updated time". */
      narrativeUpdatedAt: timestamp('narrative_updated_at', { withTimezone: true }),
      /** CJAMS "History Clearance Information": the worker's prior-history notes (sanitised rich text). */
      historyClearanceInfo: text('history_clearance_info'),
      /** CJAMS Decision grid: the worker's intake recommendation per sub-type (intake-recommendation codes). */
      intakeRecommendations: jsonb('intake_recommendations'),
      /** CJAMS Decision tab "Status" chosen by the worker on submit (intake-worker-status code). */
      workerStatus: text('worker_status'),
      /** Increment 190 (ROH-18): the supervisor's Decision "Status" on approval (intake-supervisor-status). */
      supervisorStatus: text('supervisor_status'),
      /** Screening criteria that force an immediate response (code values). */
      immediateCriteria: text('immediate_criteria').array().notNull().default([]),
      childFatality: boolean('child_fatality').notNull().default(false),
      traffickingConcern: boolean('trafficking_concern').notNull().default(false),
      providerInvolved: boolean('provider_involved').notNull().default(false),
      screenerId: uuid('screener_id').notNull(),
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      submittedDelayReason: text('submitted_delay_reason'),
      /**
       * Increment 126 (CJAMS): the intake worker's recommendation on a purpose without a screening
       * tool (intake-worker-recommendation code) and why.
       */
      workerRecommendation: text('worker_recommendation'),
      workerRecommendationNote: text('worker_recommendation_note'),
      /** Increment 84: why the supervisor decided after the screening-approval time (CJAMS: more than 2 hours). */
      decidedDelayReason: text('decided_delay_reason'),
      recommendedPathway: text('recommended_pathway'),
      recommendedResponseHours: integer('recommended_response_hours'),
      screeningRuleRef: text('screening_rule_ref'),
      /** Increment 85: screen-in, screen-out or non-cps (screening-recommendation code table). */
      recommendedDecision: text('recommended_decision'),
      decision: text('decision'),
      pathway: text('pathway'),
      responseHours: integer('response_hours'),
      decisionReason: text('decision_reason'),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
      investigationId: uuid('investigation_id'),
      /** The service case a request for services opened (casework module). */
      serviceCaseId: uuid('service_case_id'),
    },
    (t) => [uniqueIndex('report_number_uq').on(t.agencyId, t.reportNumber), tenantIsolation('report')],
  )
  .enableRLS();

export const reportParticipant = intakeSchema
  .table(
    'report_participant',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      reportId: uuid('report_id')
        .notNull()
        .references(() => report.id),
      personId: uuid('person_id')
        .notNull()
        .references(() => person.id),
      /** Code values: alleged-victim, alleged-maltreator, household-member, other. */
      roles: text('roles').array().notNull(),
      relationshipToVictim: text('relationship_to_victim'),
      /** Increment 87: CJAMS head of household (one per report). */
      headOfHousehold: boolean('head_of_household').notNull().default(false),
      /** Increment 143 (CJAMS "Person Role*"): person-role code, in-household or other (null before 143). */
      personRole: text('person_role'),
    },
    () => [tenantIsolation('report_participant')],
  )
  .enableRLS();

export const allegation = intakeSchema
  .table(
    'allegation',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      reportId: uuid('report_id')
        .notNull()
        .references(() => report.id),
      victimParticipantId: uuid('victim_participant_id')
        .notNull()
        .references(() => reportParticipant.id),
      maltreatorParticipantId: uuid('maltreator_participant_id')
        .notNull()
        .references(() => reportParticipant.id),
      /** Code value from `maltreatment-type`. */
      type: text('type').notNull(),
      /** Increment 86 (PO Q74): the SDM item under the type, e.g. gn-supervision (cps-ir.sdm-screening). */
      subtype: text('subtype'),
      incidentDate: date('incident_date'),
      injuryDetails: text('injury_details'),
      /** CPS-038: where this allegation happened (two allegations can happen at different places). */
      incidentLocation: text('incident_location'),
      incidentAddress: text('incident_address'),
    },
    () => [tenantIsolation('allegation')],
  )
  .enableRLS();
