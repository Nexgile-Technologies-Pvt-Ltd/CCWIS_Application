import { sql } from 'drizzle-orm';
import { boolean, check, date, integer, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { caseworkSchema, owned, servicePlan } from './casework.js';
import { softDelete, standardColumns } from './columns.js';
import { person, programAssignment } from './person.js';
import { providerRef } from './provider.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/** Goal, objective or action of a plan version: goals hold objectives, objectives hold actions. */
export const planItem = caseworkSchema
  .table(
    'plan_item',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      planId: uuid('plan_id')
        .notNull()
        .references(() => servicePlan.id),
      parentId: uuid('parent_id'),
      /** goal | objective | action */
      kind: text('kind').notNull(),
      text: text('text').notNull(),
      /** Actions: who is responsible (free text: worker, parent, provider) and who benefits. */
      responsible: text('responsible'),
      beneficiaryPersonIds: uuid('beneficiary_person_ids').array().notNull().default([]),
      sortOrder: integer('sort_order').notNull().default(0),
      /** Increment 92 (CJAMS goals, objectives and actions). Goal code (service-plan-goal). */
      code: text('code'),
      /** plan-item-status: in progress, achieved, not achieved. */
      status: text('status'),
      relatedNeeds: text('related_needs').array().notNull().default([]),
      relatedStrengths: text('related_strengths').array().notNull().default([]),
      responsiblePersonId: uuid('responsible_person_id'),
      startOn: date('start_on'),
      endOn: date('end_on'),
      comments: text('comments'),
    },
    () => [tenantIsolation('plan_item')],
  )
  .enableRLS();

/**
 * Increment 92 (CJAMS candidacy determination, Family First): one determination per plan version and
 * child — prevention or traditional, the criteria, the evidence-based practice referral and use.
 */
export const planCandidacy = caseworkSchema
  .table(
    'plan_candidacy',
    {
      ...owned(),
      planId: uuid('plan_id')
        .notNull()
        .references(() => servicePlan.id),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      /** candidacy-track: prevention (Family First) or traditional. */
      track: text('track').notNull(),
      candidate: boolean('candidate').notNull(),
      determinedOn: date('determined_on').notNull(),
      /** candidacy-criterion codes. */
      criteria: text('criteria').array().notNull().default([]),
      ebpReferral: boolean('ebp_referral').notNull().default(false),
      /** ebp-utilization and ebp-reason codes. */
      ebpUtilization: text('ebp_utilization'),
      ebpReason: text('ebp_reason'),
      familyFirstAttested: boolean('family_first_attested').notNull().default(false),
    },
    (t) => [
      uniqueIndex('plan_candidacy_uq').on(t.planId, t.childPersonId),
      tenantIsolation('plan_candidacy'),
    ],
  )
  .enableRLS();

/**
 * Increment 93 (CJAMS Service agreement tab): the agreement with the family — the date, signature,
 * who took part and why the family came to the agency's attention — approved by a supervisor.
 */
export const serviceAgreement = caseworkSchema
  .table(
    'service_agreement',
    {
      ...owned(),
      agreementOn: date('agreement_on').notNull(),
      signatureObtained: boolean('signature_obtained').notNull().default(false),
      signedOn: date('signed_on'),
      familyMemberIds: uuid('family_member_ids').array().notNull().default([]),
      collateral: text('collateral'),
      /** Increment 156 (CJAMS Participant › Collateral): collaterals chosen from the case's persons. */
      collateralIds: uuid('collateral_ids').array().notNull().default([]),
      /** Increment 156 (CJAMS "Select Case Associate"): a staff member; its meaning is an open question. */
      caseAssociateId: uuid('case_associate_id'),
      reason: text('reason').notNull(),
      /** draft | submitted | approved | returned */
      status: text('status').notNull(),
      submittedBy: uuid('submitted_by'),
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
      decisionNote: text('decision_note'),
    },
    () => [tenantIsolation('service_agreement')],
  )
  .enableRLS();

/** Increment 93 (CJAMS service log, minimal): a service delivered to the family, planned and actual dates. */
export const serviceLog = caseworkSchema
  .table(
    'service_log',
    {
      ...owned(),
      ...softDelete,
      service: text('service').notNull(),
      provider: text('provider'),
      personIds: uuid('person_ids').array().notNull().default([]),
      plannedStart: date('planned_start').notNull(),
      plannedEnd: date('planned_end'),
      actualStart: date('actual_start'),
      actualEnd: date('actual_end'),
      notes: text('notes'),
      /**
       * Increment 237 (OOH-41; B13): service-log-kind code — vendor (Vendor services, paid) or agency
       * (Agency provided, unpaid). Rows before 237 are agency.
       */
      kind: text('kind').notNull().default('agency'),
      /** The vendor's provider (vendor services), found by name or service type. */
      providerId: uuid('provider_id').references(() => providerRef.id),
      /** service-log-service-type code. */
      serviceType: text('service_type'),
      /** "Program name*": the client's program assignment on this case. */
      programAssignmentId: uuid('program_assignment_id').references(() => programAssignment.id),
      /** Date referred: set when the service is added (agency calendar date). */
      referredOn: date('referred_on'),
      frequency: text('frequency'),
      duration: text('duration'),
      /** Estimated begin and end (date and time); one client's same service may not overlap. */
      estimatedStart: timestamp('estimated_start', { withTimezone: true }),
      estimatedEnd: timestamp('estimated_end', { withTimezone: true }),
      /** service-end-reason code. */
      endReason: text('end_reason'),
    },
    () => [
      tenantIsolation('service_log'),
      check('service_log_kind', sql`kind IN ('vendor', 'agency')`),
      check(
        'service_log_estimated_order',
        sql`estimated_start IS NULL OR estimated_end IS NULL OR estimated_end > estimated_start`,
      ),
    ],
  )
  .enableRLS();

/**
 * Increment 95 (CJAMS plan version signatures): who signed a service plan version and how — drawn
 * on the pad, a signed copy uploaded, refused to sign, or unavailable.
 */
export const planSignature = caseworkSchema
  .table(
    'plan_signature',
    {
      ...owned(),
      ...softDelete,
      planId: uuid('plan_id')
        .notNull()
        .references(() => servicePlan.id),
      /** plan-signer-type code: parent, caregiver, child, worker, supervisor, other. */
      signerType: text('signer_type').notNull(),
      /** A person on the case, when the signer is one. */
      personId: uuid('person_id').references(() => person.id),
      name: text('name').notNull(),
      signedOn: date('signed_on').notNull(),
      /** signature-method code: drawn, uploaded, refused, unavailable. */
      method: text('method').notNull(),
      /** PNG data URL from the signature pad (method drawn). */
      drawnImage: text('drawn_image'),
      /** Where the signed copy is filed (method uploaded), e.g. a document reference. */
      uploadedReference: text('uploaded_reference'),
      comments: text('comments'),
    },
    () => [tenantIsolation('plan_signature')],
  )
  .enableRLS();

/** Increment 95 (CJAMS visitation plans): family time for a child — who, how often, where, from when. */
export const visitationPlan = caseworkSchema
  .table(
    'visitation_plan',
    {
      ...owned(),
      ...softDelete,
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      /** Increment 237: optional; "Person Involved" (`personIds`) replaces the free-text visitor. */
      visitor: text('visitor'),
      /** visit-frequency code; none when no visits are allowed (increment 237). */
      frequency: text('frequency'),
      location: text('location'),
      supervised: boolean('supervised').notNull().default(false),
      establishedOn: date('established_on').notNull(),
      endOn: date('end_on'),
      /** "Explain Visit Plan". */
      details: text('details'),
      /** Increment 237 (OOH-39; B12): "Person Involved", people on the case. */
      personIds: uuid('person_ids').array().notNull().default([]),
      /** visit-court-ordered code: yes, no, ordered-not-to-visit. */
      courtOrdered: text('court_ordered'),
      /** "No visits allowed?". */
      noVisits: boolean('no_visits').notNull().default(false),
      /** visit-conditions code: supervised, unsupervised (`supervised` follows it). */
      conditions: text('conditions'),
      /** The Conditions "Comments". */
      conditionsExplanation: text('conditions_explanation'),
      /** visit-duration code. */
      duration: text('duration'),
      /** The "Explain" beside Frequency and Visit Duration. */
      scheduleExplanation: text('schedule_explanation'),
      /** visit-location codes. */
      locations: text('locations').array().notNull().default([]),
      /** visit-transportation codes, each with its "Explain". */
      childTransport: text('child_transport'),
      childTransportExplanation: text('child_transport_explanation'),
      parentTransport: text('parent_transport'),
      parentTransportExplanation: text('parent_transport_explanation'),
    },
    () => [tenantIsolation('visitation_plan')],
  )
  .enableRLS();

/**
 * Increment 96 (CJAMS Assessments tab on the in-home case): an assessment from the catalogue
 * (`assessment.catalogue`) completed on a service case — SAFE-C, MFIRA and others an agency adds —
 * with its result, approved by a supervisor.
 */
export const caseAssessment = caseworkSchema
  .table(
    'case_assessment',
    {
      ...owned(),
      /** inhome-assessment-type code; the catalogue template. */
      template: text('template').notNull(),
      childPersonId: uuid('child_person_id').references(() => person.id),
      /** Increment 147 (CJAMS SAFE-C child grid): every child the assessment covers. */
      childPersonIds: uuid('child_person_ids').array().notNull().default([]),
      formResponseId: uuid('form_response_id').notNull(),
      result: text('result'),
      /**
       * draft | submitted | approved | returned (draft: increment 124) | completed (increment 201: a
       * template that needs no approval, completed on save).
       */
      status: text('status').notNull(),
      dueOn: date('due_on'),
      /** Increment 124: when it was last sent to the supervisor (null for a draft). */
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
      decisionNote: text('decision_note'),
      /** Increment 201 (A-10): the supervisor it was routed to (null = the case supervisor). */
      routedTo: uuid('routed_to'),
      /** Increment 201 (A-10): the supervisor's signature (PNG data URL) and reviewed date. */
      supervisorSignature: text('supervisor_signature'),
      reviewedOn: date('reviewed_on'),
      /** Increment 201 (A-8): the assessment this one was copied from (pre-filled). */
      copiedFrom: uuid('copied_from'),
      /** Increment 201 (A-18): the case documents attached from the form's documents checklist. */
      documentIds: uuid('document_ids').array().notNull().default([]),
      /** Increment 201 (A-8): a draft the worker deleted. */
      ...softDelete,
    },
    (t) => [
      tenantIsolation('case_assessment'),
      check(
        'case_assessment_status_check',
        sql`${t.status} in ('draft', 'submitted', 'approved', 'returned', 'completed')`,
      ),
    ],
  )
  .enableRLS();
