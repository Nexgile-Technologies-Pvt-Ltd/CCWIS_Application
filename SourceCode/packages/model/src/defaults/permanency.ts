import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { PERMANENCY_B10_CODE_TABLES, PERMANENCY_REVIEW_APPROVAL } from './permanency-b10.js';
import { CASE_CONNECT_PREREQUISITES, PERMANENCY_CJAMS_CODE_TABLES } from './permanency-cjams.js';
import { PERMANENCY_QUESTIONS_V3, PERMANENCY_REVIEW_DUE_RULES } from './permanency-265.js';

/**
 * The permanency plan (model2.json flow `permanency-plan`, FD 07 §1, FD 15; increment 12). The
 * worker sets the primary and concurrent goals for a child in care; the supervisor approves; the
 * plan is reviewed every 180 days (the reference hard-coded this in the browser, Q328) and ended
 * when achieved or replaced. In the reference an unknown decision word counted as approval
 * (pass09 W1); here only the approval queue's approve decision approves.
 *
 * v2 (increment 235, spec part B B10): Parent 1 and the ten plan questions are needed to submit;
 * the supervisor approves or rejects, and a rejection returns the version to the worker (the
 * approval queue's `return` decision, labelled REJECT; Q-A4).
 */
export const PERMANENCY_PLAN: WorkflowDefinition = {
  key: 'casework.permanency-plan',
  version: 2,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'returned', label: 'Rejected: returned for changes' },
    { key: 'approved', label: 'Approved (current plan)' },
    { key: 'superseded', label: 'Replaced by a newer plan', terminal: true },
    { key: 'ended', label: 'Ended', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'submitted',
      roles: ['casework.case.use'],
      guards: [
        'goals-recorded',
        'justification-when-needed',
        'child-in-care',
        'parent-recorded',
        'questions-answered',
      ],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
    { action: 'end', from: ['approved'], to: 'ended', roles: ['casework.case.use'] },
  ],
};

/**
 * Order of preference of permanency goals (FD 07 §1): reunification first, then placement with
 * relatives, adoption or guardianship, and APPLA only for youth 14 and over (OOH-34; increment
 * 235). A goal below reunification needs the reason the higher ones were ruled out.
 */
export const PERMANENCY_GOAL_RULES: DecisionTable = {
  key: 'casework.permanency-goal',
  // v2 (increment 178, FD 07 §1): the relative / non-relative variants and the goal family.
  // v3 (increment 235, OOH-34): APPLA from age 14 (was 16).
  version: 3,
  hitPolicy: 'UNIQUE',
  inputs: ['goal'],
  outputs: ['rank', 'minAge', 'needsJustification', 'family'],
  rules: [
    {
      id: 'reunification',
      when: [{ eq: 'reunification' }],
      then: { rank: 1, minAge: 0, needsJustification: false, family: 'reunification' },
    },
    {
      id: 'relative',
      when: [{ eq: 'relative' }],
      then: { rank: 2, minAge: 0, needsJustification: true, family: 'relative' },
    },
    {
      id: 'adoption',
      when: [{ eq: 'adoption' }],
      then: { rank: 3, minAge: 0, needsJustification: true, family: 'adoption' },
    },
    {
      id: 'adoption-relative',
      when: [{ eq: 'adoption-relative' }],
      then: { rank: 2, minAge: 0, needsJustification: true, family: 'adoption' },
    },
    {
      id: 'adoption-non-relative',
      when: [{ eq: 'adoption-non-relative' }],
      then: { rank: 3, minAge: 0, needsJustification: true, family: 'adoption' },
    },
    {
      id: 'guardianship-relative',
      when: [{ eq: 'guardianship-relative' }],
      then: { rank: 2, minAge: 0, needsJustification: true, family: 'guardianship' },
    },
    {
      id: 'guardianship-non-relative',
      when: [{ eq: 'guardianship-non-relative' }],
      then: { rank: 4, minAge: 0, needsJustification: true, family: 'guardianship' },
    },
    {
      id: 'guardianship',
      when: [{ eq: 'guardianship' }],
      then: { rank: 3, minAge: 0, needsJustification: true, family: 'guardianship' },
    },
    {
      id: 'appla',
      when: [{ eq: 'appla' }],
      then: { rank: 5, minAge: 14, needsJustification: true, family: 'appla' },
    },
  ],
};

export const PERMANENCY_CODE_TABLES: readonly CodeTableDefault[] = [
  ...PERMANENCY_CJAMS_CODE_TABLES,
  ...PERMANENCY_B10_CODE_TABLES,
  // 42 U.S.C. 675(5)(E)(i)–(iii): when no TPR petition is filed at 15 of 22 months (Q26-2; increment 32).
  {
    key: 'tpr-exception',
    label: 'Why no termination of parental rights petition is filed',
    values: [
      { key: 'relative-care', label: 'The child is being cared for by a relative' },
      {
        key: 'compelling-reason',
        label: "A compelling reason that filing would not be in the child's best interests",
      },
      {
        key: 'services-not-provided',
        label:
          'The agency has not provided the services the case plan says are needed for the child to return home',
      },
    ],
  },
  {
    key: 'permanency-end-reason',
    label: 'Why the permanency plan ended',
    values: [
      { key: 'achieved', label: 'Goal achieved' },
      { key: 'goal-changed', label: 'Goal changed (a new plan replaces it)' },
      { key: 'exited-care', label: 'Child exited care' },
      { key: 'other', label: 'Other' },
    ],
  },
];

export const PERMANENCY_WORKFLOWS = [PERMANENCY_PLAN, PERMANENCY_REVIEW_APPROVAL] as const;
// Increment 265: the review due date rule (decision Q4) and the questions v3 (court order received).
export const PERMANENCY_RULES = [
  PERMANENCY_GOAL_RULES,
  CASE_CONNECT_PREREQUISITES,
  PERMANENCY_REVIEW_DUE_RULES,
] as const;
export const PERMANENCY_FORMS = [PERMANENCY_QUESTIONS_V3] as const;
