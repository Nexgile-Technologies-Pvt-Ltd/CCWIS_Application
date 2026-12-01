import type { FieldDefinition, FormDefinition, SectionDefinition } from '@ccwis/engine-forms';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 235 (spec part B, B10; part A OOH-34 to OOH-36): the permanency plan as the
 * walkthrough shows it. The ten questions are word for word; each has an answer and an
 * "Explanation required" box. Question 2 covers the restrictiveness of the placement and the
 * child's adjustment, so part A's separate items are not added.
 */
export const PERMANENCY_PLAN_QUESTIONS_TEXT: readonly (readonly [string, 'yes-no-na' | 'yes-no' | null])[] = [
  [
    "If the permanency plan is to return home or relative placement, is the placement in close proximity to the child's family?",
    'yes-no-na',
  ],
  [
    "Discuss how the caregiver is meeting the safety needs of the child as well as the appropriateness and the restrictiveness of the present placement, the child's adjustment to the placement, and how the placement meets the best interest and the special needs of the child.",
    null,
  ],
  [
    "Discuss and explain changes in the child's placement during the last 6 months; discuss any anticipated changes in placement in the next 6 months.",
    null,
  ],
  ['Describe how the worker is carrying out specific court orders pertaining to the child.', null],
  [
    'Document what steps have been taken to finalize the placement for children whose permanency plan is adoption or placement at another permanent home?',
    null,
  ],
  ['What efforts were made to promote permanency for the child during this assessment period?', null],
  ['Has a Lifebook been prepared? If no, Explain?', 'yes-no'],
  [
    "Describe the parent's compliance in developing and carrying out the terms of the Service Agreement (include dates of case planning meetings, in working with the caseworker to develop the case plan. Discuss specific outcomes of ongoing and past services offered to the parent(s) during this assessment period).",
    null,
  ],
  ['Does the Provider agree with the Permanency Plan?', 'yes-no-na'],
  [
    "Discuss services being provided to other significant persons including contacts with siblings, extended family, permanent foster parents, prospective adoptive parents, etc. Describe the child's relationship with these significant others. Explain why child not placed with siblings.",
    null,
  ],
];

/** The label of every question's explanation box (B10). */
export const EXPLANATION_REQUIRED = 'Explanation required';

const question = (n: number, text: string, codeTable: string | null): SectionDefinition => {
  const answer: FieldDefinition = codeTable
    ? { key: `q${n}`, label: text, type: 'radio', codeTable, required: true }
    : { key: `q${n}`, label: text, type: 'textarea', required: true, maxLength: 4000 };
  return {
    key: `question${n}`,
    label: `Question ${n}`,
    fields: [
      answer,
      {
        key: `q${n}Explanation`,
        label: EXPLANATION_REQUIRED,
        type: 'textarea',
        required: true,
        maxLength: 4000,
      },
    ],
  };
};

/**
 * The permanency plan questions, v2 (increment 235): the ten B10 questions replace the
 * increment 178 paraphrases. The two code fields that are not in the video (court order received,
 * outcomes) leave the default; an agency may add them back in its own version. Answers are saved
 * as a draft without the required checks; the submit guard `questions-answered` needs them all.
 */
export const PERMANENCY_QUESTIONS_V2: FormDefinition = {
  key: 'casework.permanency-questions',
  version: 2,
  sections: PERMANENCY_PLAN_QUESTIONS_TEXT.map(([text, table], i) => question(i + 1, text, table)),
};

/**
 * The periodic permanency plan review with a supervisor step (increment 235, B10 review history):
 * the worker submits the review; the supervisor approves it (the next review is then due) or
 * rejects it (the worker records a new review). Reviews recorded before 235 keep the status
 * `recorded`.
 */
export const PERMANENCY_REVIEW_APPROVAL: WorkflowDefinition = {
  key: 'casework.permanency-review-approval',
  version: 1,
  initial: 'none',
  states: [
    { key: 'none', label: 'Not sent' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'approved', label: 'Approved', terminal: true },
    { key: 'returned', label: 'Rejected', terminal: true },
  ],
  transitions: [
    { action: 'submit', from: ['none'], to: 'submitted', roles: ['casework.case.use'] },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
  ],
};

export const PERMANENCY_B10_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    // TPR STATUS on the plan, from the court's parental rights records for Parent 1 and Parent 2.
    key: 'permanency-tpr-status',
    label: 'TPR status',
    values: [
      { key: 'none', label: 'Not terminated' },
      { key: 'partial', label: 'Terminated for one parent' },
      { key: 'all', label: 'Terminated for all parents on the plan' },
    ],
  },
  {
    // REVIEW STATUS (review history) and PLAN REVIEW STATUS (plans grid).
    key: 'permanency-review-status',
    label: 'Permanency plan review status',
    values: [
      { key: 'recorded', label: 'Recorded' },
      { key: 'submitted', label: 'Waiting for the supervisor' },
      { key: 'approved', label: 'Approved' },
      { key: 'returned', label: 'Rejected' },
      { key: 'due', label: 'Due' },
      { key: 'overdue', label: 'Overdue' },
      { key: 'not-applicable', label: 'Not applicable' },
    ],
  },
];
