import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Court-driven permanency (increment 26; decisions Q11-2, Q11-3, Q12-2 of 9 October 2026).
 */

/** The federal 15-of-22-months rule (42 U.S.C. 675(5)(E)); months 0 switches the indicator off. */
export const ASFA_TPR: DecisionTable = {
  key: 'casework.asfa-tpr',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'months', when: [{ eq: 'months-in-care' }], then: { value: 15 } },
    { id: 'window', when: [{ eq: 'window-months' }], then: { value: 22 } },
  ],
};

/** A continued hearing: `create` schedules the new date at once; `prompt` leaves it to the worker. */
export const CONTINUANCE: DecisionTable = {
  key: 'court.continuance',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['hearingType'],
  outputs: ['action'],
  rules: [{ id: 'all', when: [{ any: true }], then: { action: 'prompt' } }],
};

/**
 * The periodic permanency plan review. The reference's 13-question "plan remains the same" review
 * (service-case-permanency-plan.md §5.2) is not in this repository's inputs; this product default
 * follows the federal periodic review (42 U.S.C. 675(5)(B)) and the prototype's review fields, and
 * an agency replaces it with its own questions (Q26-1).
 */
export const PERMANENCY_REVIEW: FormDefinition = {
  key: 'casework.permanency-review',
  version: 1,
  sections: [
    {
      key: 'review',
      label: 'Permanency plan review',
      fields: [
        { key: 'remainsAppropriate', label: 'The permanency plan remains the right one', type: 'checkbox' },
        {
          key: 'placementNecessary',
          label: 'The placement is still necessary and appropriate',
          type: 'checkbox',
        },
        { key: 'safetyNeedsMet', label: "The child's safety needs are met", type: 'checkbox' },
        {
          key: 'closeToParents',
          label: "The placement is close to the parents' home, or the reason it is not is recorded",
          type: 'checkbox',
        },
        { key: 'servicesInPlace', label: 'The services in the plan are in place', type: 'checkbox' },
        {
          key: 'compliance',
          label: 'Extent of compliance with the case plan',
          type: 'select',
          required: true,
          codeTable: 'plan-compliance',
        },
        {
          key: 'progress',
          label: 'Progress toward alleviating the causes of the placement',
          type: 'textarea',
          required: true,
        },
        { key: 'barriers', label: 'Barriers', type: 'textarea' },
        { key: 'projectedOn', label: 'Projected date of return home or permanency', type: 'date' },
      ],
    },
  ],
};

export const COURT_PERMANENCY_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'plan-compliance',
    label: 'Compliance with the case plan',
    values: [
      { key: 'full', label: 'Fully' },
      { key: 'partial', label: 'Partly' },
      { key: 'none', label: 'Not at all' },
    ],
  },
];

export const COURT_PERMANENCY_RULES = [ASFA_TPR, CONTINUANCE] as const;
export const COURT_PERMANENCY_FORMS = [PERMANENCY_REVIEW] as const;
