import { boolean, date, integer, jsonb, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `icpc` (Minnesota RFP FR8.94–FR8.127; increment 49): the Interstate Compact on the
 * Placement of Children. Each child has their own request, also when siblings are sent together.
 */
export const icpcSchema = pgSchema('icpc');

/**
 * An outgoing ICPC request to place a child in another state (flow `mn-wf-icpc-outgoing`): drafted
 * by the family worker with its required documents, reviewed by the state compact administrator,
 * sent to the receiving state, then the receiving state's decision, communications and closure.
 */
export const icpcRequest = icpcSchema
  .table(
    'icpc_request',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      childPersonId: uuid('child_person_id').notNull(),
      /** Requests created together for siblings share the batch (FR8.102). */
      batchId: uuid('batch_id').notNull(),
      requestNumber: text('request_number').notNull(),
      /** Code table `us-state`. */
      receivingState: text('receiving_state').notNull(),
      /** Code table `icpc-placement-type`. */
      placementType: text('placement_type').notNull(),
      resourceName: text('resource_name'),
      resourceAddress: text('resource_address'),
      /** [{ key, completedOn, documentId }] against `icpc.required-documents`. */
      checklist: jsonb('checklist').notNull().default([]),
      /** draft | under-review | sent | approved | denied | closed */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      submittedBy: uuid('submitted_by'),
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      sentAt: timestamp('sent_at', { withTimezone: true }),
      sendCount: integer('send_count').notNull().default(0),
      decisionOn: date('decision_on'),
      decisionNote: text('decision_note'),
      /** [{ at, by, direction, note }]: communications with the receiving state. */
      communications: jsonb('communications').notNull().default([]),
      closedOn: date('closed_on'),
      closeReason: text('close_reason'),
      reopenCount: integer('reopen_count').notNull().default(0),
      /**
       * Increment 180: a priority placement under ICPC Regulation No. 7 (Form 101): the court's
       * order and its ground (code table icpc-priority-reason).
       */
      priority: boolean('priority').notNull().default(false),
      priorityReason: text('priority_reason'),
      priorityOrderOn: date('priority_order_on'),
      /** Increment 180: the request this one was copied from. */
      copiedFromId: uuid('copied_from_id'),
      /**
       * Increment 180 (Form 100B): [{ status: placed | changed | terminated, on, reason, newPlacement,
       * sentOn, by, at }], the placement status reported to the compact administrator.
       */
      placementStatus: jsonb('placement_status').notNull().default([]),
      /** Increment 180 (Form 100B): code table icpc-closure-reason, and when the 100B was sent. */
      closureReason: text('closure_reason'),
      closureSentOn: date('closure_sent_on'),
    },
    () => [tenantIsolation('icpc_request')],
  )
  .enableRLS();

/**
 * An incoming ICPC request from another state to place a child here (flow `mn-wf-icpc-incoming`;
 * increment 50): one record per child (FR8.102), assigned by the state compact administrator to a
 * local worker who completes the home study within the compact timeline, then the decision sent
 * back, supervision reports while the child is placed here, and closure.
 */
export const icpcIncoming = icpcSchema
  .table(
    'icpc_incoming',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      batchId: uuid('batch_id').notNull(),
      requestNumber: text('request_number').notNull(),
      /** Code table `us-state`. */
      sendingState: text('sending_state').notNull(),
      /** The sending state's own case or request reference. */
      sendingReference: text('sending_reference'),
      receivedOn: date('received_on').notNull(),
      childGivenName: text('child_given_name').notNull(),
      childFamilyName: text('child_family_name').notNull(),
      childBirthDate: date('child_birth_date'),
      /** Code table `icpc-placement-type`. */
      placementType: text('placement_type').notNull(),
      resourceName: text('resource_name').notNull(),
      resourceAddress: text('resource_address'),
      /** received | assigned | home-study-done | approved | denied | closed */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      assignedTo: uuid('assigned_to'),
      homeStudyOn: date('home_study_on'),
      /** approve | deny: the local worker's recommendation. */
      recommendation: text('recommendation'),
      recommendationNote: text('recommendation_note'),
      decisionOn: date('decision_on'),
      decisionNote: text('decision_note'),
      /** [{ on, note, by }] while the child is placed here. */
      supervisionReports: jsonb('supervision_reports').notNull().default([]),
      closedOn: date('closed_on'),
      closeReason: text('close_reason'),
      /** Increment 62 (Q50-1): the person record and courtesy-supervision case opened on approval. */
      personId: uuid('person_id'),
      serviceCaseId: uuid('service_case_id'),
    },
    () => [tenantIsolation('icpc_incoming')],
  )
  .enableRLS();
