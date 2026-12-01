import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Quality assurance case review cycles (Minnesota RFP flow `mn-wf-qa-case-review`, FR6.4, FR6.5;
 * increment 52). The QA lead sets the criteria and sample size; the sample is drawn at random once
 * (cases reviewed in the exclusion period are left out, FR6.4); reviewers complete the instrument;
 * the lead closes the cycle and exports the log.
 */
export const QA_CYCLE: WorkflowDefinition = {
  key: 'reporting.qa-cycle',
  version: 1,
  initial: 'configured',
  states: [
    { key: 'configured', label: 'Criteria set' },
    { key: 'sampled', label: 'In review' },
    { key: 'closed', label: 'Closed', terminal: true },
  ],
  transitions: [
    { action: 'sample', from: ['configured'], to: 'sampled', roles: ['reporting.qa-review.manage'] },
    {
      action: 'close',
      from: ['sampled'],
      to: 'closed',
      roles: ['reporting.qa-review.manage'],
      guards: ['reviews-complete'],
    },
  ],
};

/** Sampling rules (FR6.5: the State's rules). */
export const QA_SAMPLING: DecisionTable = {
  key: 'reporting.qa-sampling',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    // A case reviewed in a cycle sampled within this many months is not sampled again (FR6.4).
    { id: 'exclude-months', when: [{ eq: 'exclude-months' }], then: { value: 12 } },
    { id: 'max-sample', when: [{ eq: 'max-sample' }], then: { value: 200 } },
  ],
};

/** The review instrument; agencies configure their own questions. */
export const QA_CASE_REVIEW_FORM: FormDefinition = {
  key: 'reporting.qa-case-review',
  version: 1,
  sections: [
    {
      key: 'safety',
      label: 'Safety',
      fields: [
        {
          key: 'safetyAssessed',
          label: 'Safety was assessed timely and fully',
          type: 'select',
          required: true,
          codeTable: 'qa-rating',
        },
        {
          key: 'riskAddressed',
          label: 'Identified risks were addressed by the plan',
          type: 'select',
          required: true,
          codeTable: 'qa-rating',
        },
      ],
    },
    {
      key: 'permanency',
      label: 'Permanency',
      fields: [
        {
          key: 'goalAppropriate',
          label: 'The permanency goal is appropriate and current',
          type: 'select',
          required: true,
          codeTable: 'qa-rating',
        },
        {
          key: 'placementStable',
          label: "The placement is stable, or moves were in the child's interest",
          type: 'select',
          required: true,
          codeTable: 'qa-rating',
        },
      ],
    },
    {
      key: 'wellbeing',
      label: 'Well-being and engagement',
      fields: [
        {
          key: 'visitsMonthly',
          label: 'Caseworker visits were made monthly',
          type: 'select',
          required: true,
          codeTable: 'qa-rating',
        },
        {
          key: 'familyEngaged',
          label: 'The family took part in case planning',
          type: 'select',
          required: true,
          codeTable: 'qa-rating',
        },
        {
          key: 'documentation',
          label: 'Documentation is complete and timely',
          type: 'select',
          required: true,
          codeTable: 'qa-rating',
        },
      ],
    },
    {
      key: 'summary',
      label: 'Summary',
      fields: [
        { key: 'strengths', label: 'Strengths', type: 'textarea' },
        { key: 'improvements', label: 'Areas needing improvement', type: 'textarea', required: true },
      ],
    },
  ],
};

export const QA_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'qa-rating',
    label: 'QA review rating',
    values: [
      { key: 'strength', label: 'Strength' },
      { key: 'needs-improvement', label: 'Area needing improvement' },
      { key: 'not-applicable', label: 'Not applicable' },
    ],
  },
  {
    key: 'qa-outcome',
    label: 'QA review overall outcome',
    values: [
      { key: 'meets', label: 'Meets practice standards' },
      { key: 'partially-meets', label: 'Partially meets practice standards' },
      { key: 'does-not-meet', label: 'Does not meet practice standards' },
    ],
  },
];

/**
 * Where a case's county comes from (increment 75, Q63-1), for QA strata and reports: `children` (the
 * county most of the case's children live in) or `case` (the county the supervisor records on the
 * case, the children's county until then).
 */
export const CASE_COUNTY: DecisionTable = {
  key: 'casework.case-county',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [{ id: 'source', when: [{ eq: 'source' }], then: { value: 'children' } }],
};

export const QA_WORKFLOWS = [QA_CYCLE] as const;
export const QA_RULES = [QA_SAMPLING, CASE_COUNTY] as const;
export const QA_FORMS = [QA_CASE_REVIEW_FORM] as const;
