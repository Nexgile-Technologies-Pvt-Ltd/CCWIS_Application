import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import { PERMANENCY_QUESTIONS_V2 } from './permanency-b10.js';

/**
 * Increment 265 (GAP1-5, ADP1-5, ADP1-6): the permanency plan questions, v3. The worker ticks
 * "Court order received and uploaded" when the order that set the plan is in the case documents.
 * It is optional (a plan may be set before the hearing's order is filed); the ten questions of v2
 * stay word for word and required (video defect D1: they are not left blank).
 */
export const PERMANENCY_QUESTIONS_V3: FormDefinition = {
  key: 'casework.permanency-questions',
  version: 3,
  sections: [
    {
      key: 'courtOrder',
      label: 'Court order',
      fields: [{ key: 'courtOrderReceived', label: 'Court order received and uploaded', type: 'checkbox' }],
    },
    ...PERMANENCY_QUESTIONS_V2.sections,
  ],
};

/**
 * Increment 265 (decision Q4; GAP1-17, GAP4-5, GAP4-32, ADP1-12): when the review of the current
 * permanency plan is due. `basis` says what the days count from:
 * - `latest-open-removal`: the start of the child's latest open removal; no open removal, no due date;
 * - `plan-approval`: the day the supervisor approved the plan (the rule before increment 265);
 * - `none`: the plan is not reviewed.
 * Only the current (approved) plan is reviewed. Agencies change this table, not code (PR5).
 */
export const PERMANENCY_REVIEW_DUE_RULES: DecisionTable = {
  key: 'casework.permanency-review-due',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['planStatus'],
  outputs: ['basis', 'days'],
  rules: [
    {
      id: 'current-plan',
      when: [{ eq: 'approved' }],
      then: { basis: 'latest-open-removal', days: 180 },
    },
    { id: 'other', when: [{ any: true }], then: { basis: 'none', days: 0 } },
  ],
};
