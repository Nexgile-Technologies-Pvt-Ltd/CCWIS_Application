import { sql } from 'drizzle-orm';
import { check, date, integer, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { caseworkSchema, owned } from './casework.js';
import { person } from './person.js';
import { tenantIsolation } from './tenancy.js';

/**
 * Increment 239 (out-of-home spec OOH-45, OOH-46): the case plan of a child in out-of-home care,
 * one row per version. A version covers a time frame (`casework.plan-time-frame`) counted from the
 * child's removal. Its automatic sections (social history, permanency progress, service plan, youth
 * transition plan) are a snapshot of the case record, refreshed on each save while the version is
 * editable and frozen when it is sent to the supervisor; the numbered questions are the worker's
 * answers (form `casework.case-plan-questions`).
 */
export const casePlan = caseworkSchema
  .table(
    'case_plan',
    {
      ...owned(),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      versionNo: integer('version_no').notNull(),
      /** The `frame` key of `casework.plan-time-frame` and the period it gives from the removal. */
      timeFrame: text('time_frame').notNull(),
      periodFrom: date('period_from'),
      periodTo: date('period_to'),
      /** draft | submitted | approved | returned | superseded (workflow casework.case-plan). */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      /** The numbered questions: answers by field key, and the form version they were saved at. */
      answers: jsonb('answers').notNull().default({}),
      formVersion: integer('form_version'),
      /** The automatic sections as read from the case record, and when. */
      snapshot: jsonb('snapshot').notNull().default({}),
      snapshotAt: timestamp('snapshot_at', { withTimezone: true }),
      submittedBy: uuid('submitted_by'),
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
      decisionNote: text('decision_note'),
      /** When the approved version is next reviewed (every 6 months by default). */
      reviewDueOn: date('review_due_on'),
    },
    (t) => [
      uniqueIndex('case_plan_child_version').on(t.caseId, t.childPersonId, t.versionNo),
      check(
        'case_plan_status_check',
        sql`${t.status} in ('draft', 'submitted', 'approved', 'returned', 'superseded')`,
      ),
      tenantIsolation('case_plan'),
    ],
  )
  .enableRLS();
