import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 237 (spec part A OOH-39; part B B12 "Add visitation plan"): the visitation plan of a
 * child. Court Ordered? includes "ordered not to visit"; Conditions are Supervised / Unsupervised.
 * The source shows the Visit Duration, Location and Transportation fields but not their values, so
 * those lists are PLACEHOLDERS (Q237-1) for an agency to replace. Visit frequency stays where
 * increment 95 put it (`visit-frequency`, service-plan-cjams.ts).
 */
export const VISITATION_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'visit-court-ordered',
    label: 'Court ordered?',
    values: [
      { key: 'yes', label: 'Yes' },
      { key: 'no', label: 'No' },
      { key: 'ordered-not-to-visit', label: 'Ordered not to visit' },
    ],
  },
  {
    key: 'visit-conditions',
    label: 'Conditions',
    values: [
      { key: 'supervised', label: 'Supervised' },
      { key: 'unsupervised', label: 'Unsupervised' },
    ],
  },
  {
    key: 'visit-duration',
    label: 'Visit duration',
    values: [
      { key: 'one-hour', label: 'One hour' },
      { key: 'two-hours', label: 'Two hours' },
      { key: 'half-day', label: 'Half day' },
      { key: 'full-day', label: 'Full day' },
      { key: 'overnight', label: 'Overnight' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'visit-location',
    label: 'Visit location',
    values: [
      { key: 'agency-office', label: 'Agency office' },
      { key: 'parent-home', label: "Parent's home" },
      { key: 'resource-home', label: 'Resource home' },
      { key: 'community', label: 'Community setting' },
      { key: 'virtual', label: 'Virtual' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'visit-transportation',
    label: 'Transportation',
    values: [
      { key: 'agency', label: 'Agency' },
      { key: 'resource-parent', label: 'Resource parent' },
      { key: 'parent', label: 'Parent or visitor' },
      { key: 'public-transport', label: 'Public transportation' },
      { key: 'not-needed', label: 'Not needed' },
      { key: 'other', label: 'Other' },
    ],
  },
];

/**
 * OOH-39: a child in out-of-home care must have a visitation plan. Whether that holds (and its
 * wording) is configuration; 233's first-60-days list and 244's right rail read the same table.
 */
export const VISITATION_PLAN_REQUIRED: DecisionTable = {
  key: 'casework.visitation-plan-required',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['inCare'],
  outputs: ['required', 'message'],
  rules: [
    {
      id: 'in-care',
      when: [{ eq: true }],
      then: { required: true, message: 'A child in out-of-home care must have a visitation plan.' },
    },
    { id: 'other', when: [{ any: true }], then: { required: false, message: '' } },
  ],
};

/**
 * B12 Court Ordered? and No visits allowed?: a court order not to visit means no visits are
 * allowed, and a plan with no visits needs no schedule (frequency) but an explanation of the plan.
 * With visits allowed, the frequency is required (increment 95). `noVisits` true forces the box.
 */
export const VISITATION_PLAN_FIELDS: DecisionTable = {
  key: 'casework.visitation-plan-fields',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['courtOrdered', 'noVisits'],
  outputs: ['noVisitsForced', 'frequency', 'explanation'],
  rules: [
    {
      id: 'ordered-not-to-visit',
      when: [{ eq: 'ordered-not-to-visit' }, { any: true }],
      then: { noVisitsForced: true, frequency: false, explanation: true },
    },
    {
      id: 'no-visits',
      when: [{ any: true }, { eq: true }],
      then: { noVisitsForced: false, frequency: false, explanation: true },
    },
    {
      id: 'visits',
      when: [{ any: true }, { any: true }],
      then: { noVisitsForced: false, frequency: true, explanation: false },
    },
  ],
};

export const VISITATION_RULES = [VISITATION_PLAN_REQUIRED, VISITATION_PLAN_FIELDS] as const;
