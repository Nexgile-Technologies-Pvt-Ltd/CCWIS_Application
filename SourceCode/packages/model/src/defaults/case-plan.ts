import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import type { DecisionRule, DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 239 (out-of-home spec OOH-45, OOH-46; spec part B, B11 "Case Plan document sections";
 * B15 "Case Plan: review every 6 months"): the case plan of a child in out-of-home care.
 *
 * The worker chooses the child, then the time frame (`casework.plan-time-frame`), and confirms
 * that the plan pulls from the whole case record. The version starts as a Draft. Its sub-tabs are
 * the code table `case-plan-section`, in order: the automatic sections (rows of
 * `casework.case-plan-fields`) and the numbered questions (form `casework.case-plan-questions`).
 * Save keeps a draft; the paper-plane button sends it to the supervisor (workflow
 * `casework.case-plan`). The approved version is reviewed every `reviewMonths`
 * (`casework.case-plan-review`).
 */

export const CASE_PLAN_WORKFLOW: WorkflowDefinition = {
  key: 'casework.case-plan',
  version: 1,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'approved', label: 'Approved (current plan)' },
    { key: 'superseded', label: 'Replaced by a newer version', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'submitted',
      roles: ['casework.case.use'],
      guards: ['child-in-care', 'questions-answered'],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
  ],
};

/** The numbered open-text questions (OOH-46). Question 7 is the walkthrough's wording. */
export const CASE_PLAN_QUESTIONS_TEXT: readonly string[] = [
  "Describe the child's current needs and strengths.",
  "Describe the child's adjustment to the placement and how the placement meets the child's needs.",
  'List the services to facilitate permanency, with the dates they were offered or provided.',
  "Describe the parents' relationship with the child, including visits and other contacts.",
  "Describe the services offered to the parents and the parents' progress.",
  "Describe the services offered to the provider to meet the child's needs.",
  'List mandates of court order',
  "Describe the child's legal information: custody, court status and the next hearing.",
  "Describe the child's health and education needs and the services that meet them.",
  'Describe the steps to reach the permanency goal and the expected date of permanency.',
];

const question = (text: string, i: number): FieldDefinition => ({
  key: `q${i + 1}`,
  label: `${i + 1}. ${text}`,
  type: 'textarea',
  required: true,
  maxLength: 8000,
});

/**
 * The case plan questions, v1. Every answer is "user input" (the info icon says so). Save keeps a
 * draft without the required checks; the submit guard `questions-answered` needs every answer.
 */
export const CASE_PLAN_QUESTIONS: FormDefinition = {
  key: 'casework.case-plan-questions',
  version: 1,
  sections: [
    { key: 'questions', label: 'Case plan questions', fields: CASE_PLAN_QUESTIONS_TEXT.map(question) },
  ],
};

/**
 * The automatic fields of each sub-tab and where each comes from (rules are data: an agency may
 * relabel, reorder, drop or add fields). Input `section` (a key of `case-plan-section`); COLLECT.
 *
 * Outputs:
 * - `field`, `label`, `order`: the field and its place in the sub-tab;
 * - `source`: where the value is read, in this vocabulary:
 *   - `social-history:<answer>`: the child's current social history record (247; `answers.child`),
 *     `social-history:@recorded` its date;
 *   - `permanency:<attribute>`: the child's current permanency plan (the approved one, else the
 *     latest version): `primaryGoal`, `concurrentGoal`, `goalSetOn`, `targetOn`, `status`;
 *   - `fact:<key>`: the latest out-of-home fact (233's sources) about the child or the case;
 *     `fact-open:<key>` the latest one still open today; `facts:<key>` every one, newest first.
 *     `a|b` = either key. A source's read permission still applies when the plan is shown;
 *   - `note`: no record; the field shows `note`.
 * - `sourceLabel`: what the field's info icon shows;
 * - `minAge`: the field applies from this age (null = any age);
 * - `note`: the text of a `note` field.
 */
type FieldRow = {
  readonly field: string;
  readonly label: string;
  readonly source: string;
  readonly sourceLabel: string;
  readonly minAge?: number;
  readonly note?: string;
};

export const CASE_PLAN_SECTIONS = [
  'social-history',
  'permanency-progress',
  'service-plan',
  'legacy-ytp',
  'youth-transition-plan',
  'questions',
] as const;

const FIELDS: Readonly<
  Record<Exclude<(typeof CASE_PLAN_SECTIONS)[number], 'questions'>, readonly FieldRow[]>
> = {
  'social-history': [
    {
      field: 'recordedOn',
      label: 'Social history recorded on',
      source: 'social-history:@recorded',
      sourceLabel: "Social history: the date of the child's current record",
    },
    {
      field: 'placement',
      label: 'What happened to necessitate placement',
      source: 'social-history:placement',
      sourceLabel: 'Social history: Necessitate Placement',
    },
    {
      field: 'familyHistory',
      label: 'Family history',
      source: 'social-history:familyHistory',
      sourceLabel: 'Social history: Family History',
    },
    {
      field: 'childDescription',
      label: 'Description of the child on entry',
      source: 'social-history:childDescription',
      sourceLabel: 'Social history: Description of Child on entry',
    },
  ],
  'permanency-progress': [
    {
      field: 'removal',
      label: 'Removal',
      source: 'fact:removal.removal',
      sourceLabel: "Removal and placement: the child's removal",
    },
    {
      field: 'currentPlacement',
      label: 'Current placement',
      source: 'fact-open:removal.placement|removal.living-arrangement',
      sourceLabel: 'Removal and placement: the current placement or living arrangement',
    },
    {
      field: 'placementHistory',
      label: 'Placements and living arrangements',
      source: 'facts:removal.placement|removal.living-arrangement',
      sourceLabel: 'Removal and placement: every placement and living arrangement',
    },
    {
      field: 'legalCustody',
      label: 'Legal custody',
      source: 'fact-open:court.custody',
      sourceLabel: 'Court: the current legal custody',
    },
    {
      field: 'assessments',
      label: 'Assessments',
      source: 'facts:assessment',
      sourceLabel: 'Assessments: approved or completed assessments about the child',
    },
    {
      field: 'primaryGoal',
      label: 'Primary permanency plan',
      source: 'permanency:primaryGoal',
      sourceLabel: "Permanency: the child's current permanency plan",
    },
    {
      field: 'concurrentGoal',
      label: 'Concurrent permanency plan',
      source: 'permanency:concurrentGoal',
      sourceLabel: "Permanency: the child's current permanency plan",
    },
    {
      field: 'goalSetOn',
      label: 'Plan established date',
      source: 'permanency:goalSetOn',
      sourceLabel: "Permanency: the child's current permanency plan",
    },
    {
      field: 'planStatus',
      label: 'Permanency plan status',
      source: 'permanency:status',
      sourceLabel: "Permanency: the child's current permanency plan",
    },
  ],
  'service-plan': [
    {
      field: 'servicePlan',
      label: 'Approved service plan',
      source: 'fact:casework.service-plan-approved',
      sourceLabel: 'Service plan: the latest approved version',
    },
    {
      field: 'visitationPlans',
      label: 'Visitation plans',
      source: 'facts:casework.visitation-plan',
      sourceLabel: "Services: the child's visitation plans",
    },
    {
      field: 'serviceLog',
      label: 'Services in the service log',
      source: 'facts:casework.service-log',
      sourceLabel: 'Services: the service log',
    },
  ],
  'legacy-ytp': [
    {
      field: 'legacy',
      label: 'Legacy youth transition plan',
      source: 'note',
      sourceLabel: 'No record: the product keeps no earlier youth transition plan format',
      note: 'There is no legacy youth transition plan for this child.',
    },
  ],
  'youth-transition-plan': [
    {
      field: 'transitionPlan',
      label: 'Approved youth transition plan',
      source: 'fact:transition-plan.approved',
      sourceLabel: 'Services: the latest approved youth transition plan (youth 14 and over)',
      minAge: 14,
    },
  ],
};

const fieldRules: DecisionRule[] = Object.entries(FIELDS).flatMap(([section, rows]) =>
  rows.map((r, i) => ({
    id: `${section}-${r.field}`,
    when: [{ eq: section }],
    then: {
      field: r.field,
      label: r.label,
      order: i + 1,
      source: r.source,
      sourceLabel: r.sourceLabel,
      minAge: r.minAge ?? null,
      note: r.note ?? null,
    },
  })),
);

export const CASE_PLAN_FIELDS: DecisionTable = {
  key: 'casework.case-plan-fields',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['section'],
  outputs: ['field', 'label', 'order', 'source', 'sourceLabel', 'minAge', 'note'],
  rules: fieldRules,
};

/** B15: the approved case plan is reviewed every 6 months (a new version, sent for approval). */
export const CASE_PLAN_REVIEW: DecisionTable = {
  key: 'casework.case-plan-review',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['plan'],
  outputs: ['reviewMonths'],
  rules: [{ id: 'case-plan', when: [{ any: true }], then: { reviewMonths: 6 } }],
};

export const CASE_PLAN_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    // The sub-tabs, in order (B11 "Case Plan document sections", then the questions).
    key: 'case-plan-section',
    label: 'Case plan section',
    values: [
      { key: 'social-history', label: 'Social History' },
      { key: 'permanency-progress', label: 'Permanency Progress' },
      { key: 'service-plan', label: 'Service Plan' },
      { key: 'legacy-ytp', label: 'Legacy YTP' },
      { key: 'youth-transition-plan', label: 'Youth Transition Plan' },
      { key: 'questions', label: 'Case Plan Questions' },
    ],
  },
];

export const CASE_PLAN_WORKFLOWS: readonly WorkflowDefinition[] = [CASE_PLAN_WORKFLOW];
export const CASE_PLAN_FORMS: readonly FormDefinition[] = [CASE_PLAN_QUESTIONS];
export const CASE_PLAN_RULES: readonly DecisionTable[] = [CASE_PLAN_FIELDS, CASE_PLAN_REVIEW];
