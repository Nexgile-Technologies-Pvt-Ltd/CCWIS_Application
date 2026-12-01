import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Increment 236 (out-of-home spec part B, B12 Prevention services eligibility; part A OOH-38
 * "eligible by age"): the EBP Reason set automatically from the child's age on the date of the
 * determination. A child at or over `gte` gets "Youth Not Eligibility based on Age" (code table
 * `ebp-reason`, key `not-eligible-age`); otherwise the worker chooses the reason. The age (18, the
 * Family First prevention candidacy age) is a product default for the agency to confirm.
 */
export const CANDIDACY_AGE_REASON: DecisionTable = {
  key: 'casework.candidacy-age-reason',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['age'],
  outputs: ['ebpReason'],
  rules: [
    { id: 'over-age', when: [{ gte: 18 }], then: { ebpReason: 'not-eligible-age' } },
    { id: 'in-age', when: [{ any: true }], then: { ebpReason: '' } },
  ],
};

/**
 * Increment 236 (B12 versions grid, Documents column; OOH-40 Print): the service plan documents a
 * version offers, comma separated, in order. A case with a child in out-of-home care (an approved
 * removal not yet ended) prints the Out-of-Home document and, for the children at home, the In-Home
 * one; any other case the In-Home document.
 */
export const SERVICE_PLAN_DOCUMENTS: DecisionTable = {
  key: 'casework.service-plan-documents',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['outOfHome'],
  outputs: ['documents'],
  rules: [
    { id: 'out-of-home', when: [{ eq: true }], then: { documents: 'in-home,out-of-home' } },
    { id: 'in-home', when: [{ any: true }], then: { documents: 'in-home' } },
  ],
};

export const SERVICE_PLAN_B12_RULES: readonly DecisionTable[] = [
  CANDIDACY_AGE_REASON,
  SERVICE_PLAN_DOCUMENTS,
];
