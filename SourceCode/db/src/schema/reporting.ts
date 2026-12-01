import {
  boolean,
  date,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { standardColumns } from './columns.js';
import { person } from './person.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `reporting` (ADR-006; increment 31): federal extracts derived from the canonical model.
 * Records are never hand-edited; corrections happen in the source data and a new run is generated.
 */
export const reportingSchema = pgSchema('reporting');

/**
 * An AFCARS out-of-home care file for one report period (45 CFR 1355.43(a)): generated, sent to the
 * reviewer, approved for transmission or returned. Transmission to the Children's Bureau is manual.
 */
export const afcarsRun = reportingSchema
  .table(
    'afcars_run',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      periodStart: date('period_start').notNull(),
      periodEnd: date('period_end').notNull(),
      /** generated | submitted | approved | returned | superseded */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      recordCount: integer('record_count').notNull().default(0),
      /** Per element: applicable records, records in error and the percentage (1355.46(e)(2)). */
      elementSummary: jsonb('element_summary').notNull(),
      /** Every element within the configured error threshold (1355.46(d)(1)). */
      meetsStandard: boolean('meets_standard').notNull(),
      /** The configuration versions the run used (mapping and parameters). */
      rulesRef: text('rules_ref').notNull(),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
    },
    () => [tenantIsolation('afcars_run')],
  )
  .enableRLS();

/** One child in the out-of-home care reporting population (1355.42(a)) with the derived elements. */
export const afcarsRecord = reportingSchema
  .table(
    'afcars_record',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      runId: uuid('run_id')
        .notNull()
        .references(() => afcarsRun.id),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      /** The case to correct the source data on (the latest episode's case). */
      caseId: uuid('case_id').notNull(),
      /** 1355.44(a)(4): stable, non-identifying record number. */
      recordNumber: text('record_number').notNull(),
      /** Element values keyed by CFR citation, e.g. `b.1`; histories are arrays. */
      elements: jsonb('elements').notNull(),
      /** [{ element, kind: missing | invalid | inconsistent | tardy, message }] */
      errors: jsonb('errors').notNull(),
    },
    (t) => [
      uniqueIndex('afcars_record_run_child_uq').on(t.runId, t.childPersonId),
      tenantIsolation('afcars_record'),
    ],
  )
  .enableRLS();

/**
 * A quality assurance case review cycle (Minnesota RFP flow `mn-wf-qa-case-review`, FR6.4, FR6.5;
 * increment 52): the QA lead's criteria and sample size; the random sample is drawn once with a
 * recorded seed, so it can be reproduced for the audit; the cycle closes when the reviews are done.
 */
export const qaCycle = reportingSchema
  .table(
    'qa_cycle',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      name: text('name').notNull(),
      /** { caseTypes: string[], status: 'open' | 'any', openedFrom?, openedTo? } */
      criteria: jsonb('criteria').notNull(),
      sampleSize: integer('sample_size').notNull(),
      /** configured | sampled | closed */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      /** The random seed and the number of eligible cases when the sample was drawn. */
      seed: integer('seed'),
      poolSize: integer('pool_size'),
      sampledAt: timestamp('sampled_at', { withTimezone: true }),
      closedAt: timestamp('closed_at', { withTimezone: true }),
      closeNote: text('close_note'),
      /**
       * Increment 163: the review instrument (a form) and its version, fixed when the cycle is created;
       * null on cycles before increment 163 (the form `reporting.qa-case-review`, current version).
       */
      instrumentKey: text('instrument_key'),
      instrumentVersion: integer('instrument_version'),
      /** Increment 163: the version of workflow `reporting.qa-review` the cycle's reviews follow. */
      reviewWorkflowVersion: integer('review_workflow_version'),
      /** Increment 163: the period under review (YYYY-MM-DD), when the lead sets one. */
      periodFrom: date('period_from'),
      periodTo: date('period_to'),
    },
    () => [tenantIsolation('qa_cycle')],
  )
  .enableRLS();

/** One sampled case's review in a cycle: the instrument (form response) and the outcome. */
export const qaReview = reportingSchema
  .table(
    'qa_review',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      cycleId: uuid('cycle_id')
        .notNull()
        .references(() => qaCycle.id),
      caseId: uuid('case_id').notNull(),
      caseNumber: text('case_number').notNull(),
      /** Workflow `reporting.qa-review` (increment 163): pending | assigned | submitted | returned | approved. */
      status: text('status').notNull(),
      /** The assigned reviewer (increment 163; before it, who completed the review). */
      reviewerId: uuid('reviewer_id'),
      responseId: uuid('response_id'),
      /** Code table `qa-outcome`. */
      outcome: text('outcome'),
      /** When the review was approved (before increment 163: completed). */
      completedAt: timestamp('completed_at', { withTimezone: true }),
      /** Increment 163: assignment, the saved answers, the ratings and the QA supervisor's decision. */
      assignedAt: timestamp('assigned_at', { withTimezone: true }),
      answers: jsonb('answers'),
      /**
       * Which items apply to the case ({ item: { applicable, reason } }), worked out from
       * `reporting.qa-item-applicability` when the sample is drawn.
       */
      applicability: jsonb('applicability'),
      /** Per item: { rating, outcome, applicable, reason }. */
      itemRatings: jsonb('item_ratings'),
      /** Per outcome: { rating, applicable, strengths, needsImprovement }. */
      outcomeRatings: jsonb('outcome_ratings'),
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      decidedBy: uuid('decided_by'),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
      decisionNote: text('decision_note'),
    },
    (t) => [uniqueIndex('qa_review_cycle_case_uq').on(t.cycleId, t.caseId), tenantIsolation('qa_review')],
  )
  .enableRLS();

/**
 * An NYTD file for one report period (45 CFR 1356.83(a): October–March and April–September;
 * increment 159): generated, sent to the reviewer, approved for transmission or returned. As AFCARS,
 * transmission to the Children's Bureau stays manual.
 */
export const nytdRun = reportingSchema
  .table(
    'nytd_run',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      periodStart: date('period_start').notNull(),
      periodEnd: date('period_end').notNull(),
      /** The file is due on this date (1356.85(a): 45 days after the period by default). */
      dueOn: date('due_on').notNull(),
      /** generated | submitted | approved | returned | superseded */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      recordCount: integer('record_count').notNull().default(0),
      /** Youth in each population: { served, baseline, followup }. */
      populationCounts: jsonb('population_counts').notNull(),
      /** Per element: applicable records, records in error, the percentage (1356.85(b)). */
      elementSummary: jsonb('element_summary').notNull(),
      /** Outcomes participation of youth in care and discharged youth (1356.85(b)). */
      participation: jsonb('participation').notNull(),
      /** Every element error-free in the configured share of records, and participation met. */
      meetsStandard: boolean('meets_standard').notNull(),
      /** The configuration versions the run used (mapping, parameters, validation). */
      rulesRef: text('rules_ref').notNull(),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
    },
    () => [tenantIsolation('nytd_run')],
  )
  .enableRLS();

/** One youth in the NYTD file (served, baseline or follow-up population; 1356.81) and the elements. */
export const nytdRecord = reportingSchema
  .table(
    'nytd_record',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      runId: uuid('run_id')
        .notNull()
        .references(() => nytdRun.id),
      personId: uuid('person_id')
        .notNull()
        .references(() => person.id),
      /** The youth's latest foster care case, when there is one (to correct the source data). */
      caseId: uuid('case_id'),
      /** 1356.83(g)(3): the same encrypted number as the youth's AFCARS record. */
      recordNumber: text('record_number').notNull(),
      /** served | baseline | followup */
      populations: text('populations').array().notNull(),
      /** Element values keyed by the 1356.83(g) element number; null when blank. */
      elements: jsonb('elements').notNull(),
      /** [{ element, kind: missing | invalid | inconsistent, message }] */
      errors: jsonb('errors').notNull(),
    },
    (t) => [uniqueIndex('nytd_record_run_person_uq').on(t.runId, t.personId), tenantIsolation('nytd_record')],
  )
  .enableRLS();
