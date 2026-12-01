import {
  boolean,
  date,
  index,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { serviceCase } from './casework.js';
import { softDelete, standardColumns } from './columns.js';
import { person } from './person.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `court` (data model §2.8; increment 11): petitions, hearings, court orders with findings,
 * legal custody and termination of parental rights, recorded on a service case for a child.
 */
export const courtSchema = pgSchema('court');

const owned = () => ({
  ...standardColumns,
  agencyId: agencyIdColumn().references(() => agency.id),
  caseId: uuid('case_id')
    .notNull()
    .references(() => serviceCase.id),
});

/** A petition or other legal action about a child (code value petition-type). */
export const legalAction = courtSchema
  .table(
    'legal_action',
    {
      ...owned(),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      type: text('type').notNull(),
      filedOn: date('filed_on').notNull(),
      court: text('court').notNull(),
      docketNumber: text('docket_number'),
      /** open | dismissed | closed */
      status: text('status').notNull(),
      note: text('note'),
      /** Increment 189 (ADP-9; MAP r643-650): the other clients named on the petition. */
      otherClientPersonIds: uuid('other_client_person_ids').array().notNull().default([]),
      /**
       * Increment 189 (ADP-9): the CJAMS Petition Details: child's attorney, LDSS attorney, witness, and
       * the group of a petition filed for several children at once (one row per child).
       */
      details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    },
    () => [tenantIsolation('legal_action')],
  )
  .enableRLS();

/**
 * Increment 241 (OOH-12, spec part B §B2 "Court case numbers"): the court case number a court gave
 * a client on the service case, recorded once (not per hearing), with its start and end dates.
 */
export const courtCase = courtSchema
  .table(
    'court_case',
    {
      ...owned(),
      clientPersonId: uuid('client_person_id')
        .notNull()
        .references(() => person.id),
      courtCaseNumber: text('court_case_number').notNull(),
      startOn: date('start_on').notNull(),
      endOn: date('end_on'),
    },
    (t) => [index('court_case_case_idx').on(t.caseId), tenantIsolation('court_case')],
  )
  .enableRLS();

/** A hearing in a legal action: scheduled, then held, continued or cancelled. */
export const hearing = courtSchema
  .table(
    'hearing',
    {
      ...owned(),
      legalActionId: uuid('legal_action_id')
        .notNull()
        .references(() => legalAction.id),
      /** Code value (hearing-type): shelter, adjudicatory, disposition, review, permanency, tpr, adoption. */
      type: text('type').notNull(),
      scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
      /** scheduled | held | continued | cancelled */
      status: text('status').notNull(),
      heldAt: timestamp('held_at', { withTimezone: true }),
      judge: text('judge'),
      continuanceReason: text('continuance_reason'),
      note: text('note'),
      /** Increment 177 (CJAMS Update Hearing, MAP r651-670): notice, magistrate, state, county, flags. */
      details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
      /** Increment 241 (OOH-12): the court case (court case number) the hearing is heard under. */
      courtCaseId: uuid('court_case_id').references(() => courtCase.id),
    },
    () => [tenantIsolation('hearing')],
  )
  .enableRLS();

/**
 * One order per held hearing, with the findings IV-E relies on (FD 11): contrary to welfare,
 * reasonable efforts to prevent removal and to finalise the permanency plan.
 */
export const courtOrder = courtSchema
  .table(
    'court_order',
    {
      ...owned(),
      hearingId: uuid('hearing_id')
        .notNull()
        .references(() => hearing.id),
      orderedOn: date('ordered_on').notNull(),
      /** Code value (order-type). */
      type: text('type').notNull(),
      contraryToWelfare: boolean('contrary_to_welfare'),
      reasonableEffortsPrevent: boolean('reasonable_efforts_prevent'),
      reasonableEffortsPermanency: boolean('reasonable_efforts_permanency'),
      bestInterest: boolean('best_interest'),
      /** Code value (permanency-goal) set or confirmed by the court. */
      permanencyGoal: text('permanency_goal'),
      /** Code value (qrtp-decision): approved, disapproved; null when not a QRTP placement. */
      qrtpDecision: text('qrtp_decision'),
      /** Recorded when the court found no reasonable efforts (the worker acknowledged the IV-E impact). */
      noEffortsAcknowledged: boolean('no_efforts_acknowledged').notNull().default(false),
      note: text('note'),
      /**
       * Increment 177 (CJAMS Court Order, MAP r671-712): the hearing outcomes (code values
       * hearing-outcome, several), the removal episode the order is about (casework removal id), and
       * the court ordered language, delay, checklist and health care decision maker.
       */
      outcomes: text('outcomes').array().notNull().default([]),
      removalId: uuid('removal_id'),
      details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    },
    (t) => [uniqueIndex('court_order_hearing_uq').on(t.hearingId), tenantIsolation('court_order')],
  )
  .enableRLS();

/** Who has legal custody of a child, and when; periods may not overlap. */
export const legalCustody = courtSchema
  .table(
    'legal_custody',
    {
      ...owned(),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      /** Code value (custodian-type): agency, parent, relative, guardian, other agency. */
      custodian: text('custodian').notNull(),
      custodianName: text('custodian_name'),
      fromOn: date('from_on').notNull(),
      toOn: date('to_on'),
      orderId: uuid('order_id').references(() => courtOrder.id),
      /** Increment 177 (MAP r713-722): the custodian on the case, and relationship, address, phones, reason. */
      custodianPersonId: uuid('custodian_person_id').references(() => person.id),
      details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
      /** Increment 227 (OOH-D-12): a mistaken record is deleted (DM8 soft delete) with its reason. */
      ...softDelete,
      deletedReason: text('deleted_reason'),
    },
    () => [tenantIsolation('legal_custody')],
  )
  .enableRLS();

/** Termination or relinquishment of one parent's rights to a child. */
export const parentalRights = courtSchema
  .table(
    'parental_rights',
    {
      ...owned(),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      parentPersonId: uuid('parent_person_id')
        .notNull()
        .references(() => person.id),
      /** Code value (tpr-status): terminated, relinquished, deceased-parent. */
      status: text('status').notNull(),
      effectiveOn: date('effective_on').notNull(),
      appealed: boolean('appealed').notNull().default(false),
      orderId: uuid('order_id').references(() => courtOrder.id),
      /** Increment 177 (MAP r304-319): granted | denied (a denied TPR leaves the rights in place). */
      decision: text('decision'),
      details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    },
    (t) => [
      uniqueIndex('parental_rights_uq').on(t.childPersonId, t.parentPersonId),
      tenantIsolation('parental_rights'),
    ],
  )
  .enableRLS();
