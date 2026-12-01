import { sql } from 'drizzle-orm';
import { check, date, integer, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { caseworkSchema, owned } from './casework.js';
import { person } from './person.js';
import { tenantIsolation } from './tenancy.js';

/**
 * Increment 240 (out-of-home spec OOH-47 to OOH-49; spec part B, B14): the youth transition plan of
 * a youth aged 14 or over, one row per version, under the service case's Services tab.
 *
 * - A version covers a Period Range (`casework.plan-time-frame`, counted from the youth's removal)
 *   or a Date Range (`range_type`), from `period_from` to `period_to`.
 * - `sections` holds the user input of each page of the form `casework.transition-plan`, by section
 *   key; `snapshot` holds the automatic fields as read from the record (person, health, permanency
 *   plan), refreshed on each save while the version is editable and frozen when it is sent.
 * - `documents` lists the case documents uploaded on the YTP MEETING page (ids only; the files are
 *   in the documents module).
 * - Copy Version makes a new Draft: `copied_from_id` names the source version.
 */
export const transitionPlan = caseworkSchema
  .table(
    'transition_plan',
    {
      ...owned(),
      youthPersonId: uuid('youth_person_id')
        .notNull()
        .references(() => person.id),
      versionNo: integer('version_no').notNull(),
      /** period | date (code table ytp-range-type). */
      rangeType: text('range_type').notNull(),
      /** The `frame` key of `casework.plan-time-frame` for a Period Range; null for a Date Range. */
      timeFrame: text('time_frame'),
      periodFrom: date('period_from').notNull(),
      periodTo: date('period_to'),
      /** draft | submitted | approved | returned | superseded (workflow casework.transition-plan). */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      sections: jsonb('sections').notNull().default({}),
      formVersion: integer('form_version'),
      snapshot: jsonb('snapshot').notNull().default({}),
      snapshotAt: timestamp('snapshot_at', { withTimezone: true }),
      documents: jsonb('documents').notNull().default([]),
      copiedFromId: uuid('copied_from_id'),
      /** The supervisor chosen on Send For Approval. */
      supervisorId: uuid('supervisor_id'),
      submittedBy: uuid('submitted_by'),
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
      decisionNote: text('decision_note'),
    },
    (t) => [
      uniqueIndex('transition_plan_youth_version').on(t.caseId, t.youthPersonId, t.versionNo),
      check(
        'transition_plan_status_check',
        sql`${t.status} in ('draft', 'submitted', 'approved', 'returned', 'superseded')`,
      ),
      check('transition_plan_range_check', sql`${t.rangeType} in ('period', 'date')`),
      tenantIsolation('transition_plan'),
    ],
  )
  .enableRLS();
