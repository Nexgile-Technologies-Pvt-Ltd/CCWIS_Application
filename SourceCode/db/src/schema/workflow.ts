import {
  bigint,
  index,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { standardColumns } from './columns.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `workflow` (engineering-standard §6.1; decision D1-1): one approval queue for every
 * approval type, and timers with due dates. The record's own status changes in the same
 * transaction as the approval decision.
 */
export const workflowSchema = pgSchema('workflow');

export const approvalStatus = workflowSchema.enum('approval_status', [
  'pending',
  'approved',
  'returned',
  'cancelled',
]);
export const timerStatus = workflowSchema.enum('timer_status', ['open', 'satisfied', 'overdue', 'cancelled']);

export const approvalRequest = workflowSchema
  .table(
    'approval_request',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      /** e.g. `intake.report`, `investigation.assessment`. */
      subjectType: text('subject_type').notNull(),
      subjectId: uuid('subject_id').notNull(),
      /** The record the subject belongs to (report or investigation), for links and timelines. */
      recordType: text('record_type').notNull(),
      recordId: uuid('record_id').notNull(),
      kind: text('kind').notNull(),
      title: text('title').notNull(),
      summary: text('summary').notNull().default(''),
      submittedBy: uuid('submitted_by').notNull(),
      submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull(),
      /** Increment 84: the supervisor the submitter chose (CJAMS intake: default and alternatives); null for anyone who may decide. */
      assignedTo: uuid('assigned_to'),
      dueAt: timestamp('due_at', { withTimezone: true }),
      status: approvalStatus('status').notNull().default('pending'),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
      decision: text('decision'),
      note: text('note'),
      /**
       * Increment 156 (CJAMS approval inbox and Decision tab): what the submitter adds to the item —
       * the purchase authorization id, the assessment template (SUB TYPE), the closure Status and
       * Decision, and the submitter's comments. Free of business logic; display only.
       */
      details: jsonb('details').$type<Record<string, string>>().notNull().default({}),
    },
    (t) => [
      index('approval_request_pending_idx').on(t.status, t.submittedAt),
      index('approval_request_record_idx').on(t.recordType, t.recordId),
      tenantIsolation('approval_request'),
    ],
  )
  .enableRLS();

export const timer = workflowSchema
  .table(
    'timer',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      recordType: text('record_type').notNull(),
      recordId: uuid('record_id').notNull(),
      key: text('key').notNull(),
      label: text('label').notNull(),
      dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
      status: timerStatus('status').notNull().default('open'),
      satisfiedAt: timestamp('satisfied_at', { withTimezone: true }),
      /** Who sees it as theirs: the assignee user, or a role key for queue items. */
      ownerUserId: uuid('owner_user_id'),
      /** Decision table that produced the due date, with its version (PR5). */
      ruleRef: text('rule_ref'),
    },
    (t) => [
      index('timer_open_idx').on(t.status, t.dueAt),
      index('timer_record_idx').on(t.recordType, t.recordId),
      tenantIsolation('timer'),
    ],
  )
  .enableRLS();

/**
 * Increment 120 (CJAMS ASSIGNMENTS tab; CPS and service case closure "end-dates all caseworker
 * assignments"): who was assigned to a case, with which responsibility, from when to when.
 */
export const caseAssignment = workflowSchema
  .table(
    'case_assignment',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      recordType: text('record_type').notNull(),
      recordId: uuid('record_id').notNull(),
      userId: uuid('user_id').notNull(),
      /** Code value from assignment-responsibility (primary worker, family worker, supervisor). */
      responsibility: text('responsibility').notNull(),
      startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
      endedAt: timestamp('ended_at', { withTimezone: true }),
      /** Code value from assignment-end-reason (reassigned, case closed). */
      endReason: text('end_reason'),
    },
    (t) => [
      index('case_assignment_record_idx').on(t.recordType, t.recordId),
      tenantIsolation('case_assignment'),
    ],
  )
  .enableRLS();

/** Per-agency counters for business numbers (report, case, person); the row lock serialises callers. */
export const numberSequence = workflowSchema
  .table(
    'number_sequence',
    {
      agencyId: agencyIdColumn().references(() => agency.id),
      name: text('name').notNull(),
      nextValue: bigint('next_value', { mode: 'number' }).notNull().default(1),
    },
    (t) => [primaryKey({ columns: [t.agencyId, t.name] }), tenantIsolation('number_sequence')],
  )
  .enableRLS();

/**
 * Scheduled jobs (increment 64): one row per job and period, claimed before the job runs, so a job
 * runs once per period however often the scheduler starts the job runner.
 */
export const jobRun = workflowSchema
  .table(
    'job_run',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      jobKey: text('job_key').notNull(),
      /** The period the run covers, e.g. 2026-10 for a monthly job. */
      period: text('period').notNull(),
      /** running | done | failed */
      status: text('status').notNull(),
      result: jsonb('result'),
      finishedAt: timestamp('finished_at', { withTimezone: true }),
    },
    (t) => [uniqueIndex('job_run_period_uq').on(t.agencyId, t.jobKey, t.period), tenantIsolation('job_run')],
  )
  .enableRLS();
