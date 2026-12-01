import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Youth credit checks (42 U.S.C. 675(5)(I); Minnesota RFP flow `mn-wf-youth-credit-report`,
 * FR4.178–FR4.207; increment 51). A youth in care from the start age gets a check every interval.
 * A check without an SSN on file is blocked until the family worker records another verification
 * (FR4.181: incomplete identities are never submitted). The state batch administrator submits the
 * validated checks to the bureaus and records the results per bureau (FR4.197); the family worker
 * reviews the reports with the youth and notes disputes.
 */
export const CREDIT_CHECK: WorkflowDefinition = {
  key: 'casework.credit-check',
  version: 1,
  initial: 'blocked',
  states: [
    { key: 'blocked', label: 'Identity to verify' },
    { key: 'validated', label: 'Ready for the next batch' },
    { key: 'submitted', label: 'Sent to the credit bureaus' },
    { key: 'received', label: 'Reports received; review with the youth' },
    { key: 'reviewed', label: 'Reviewed with the youth', terminal: true },
  ],
  transitions: [
    { action: 'validate', from: ['blocked'], to: 'validated', roles: ['casework.credit-check.use'] },
    { action: 'submit', from: ['validated'], to: 'submitted', roles: ['casework.credit-check.batch'] },
    { action: 'receive', from: ['submitted'], to: 'received', roles: ['casework.credit-check.batch'] },
    // A bureau that failed is sent again in the next batch.
    { action: 'resubmit', from: ['submitted'], to: 'validated', roles: ['casework.credit-check.batch'] },
    { action: 'review', from: ['received'], to: 'reviewed', roles: ['casework.credit-check.use'] },
  ],
};

/** When youth become eligible, how often (federal: from 14, every year) and the review timeframe. */
export const CREDIT_CHECK_PARAMETERS: DecisionTable = {
  key: 'casework.credit-check-parameters',
  // v2 (increment 64): the end age (Q51-2) and the monthly automatic run (Q51-1).
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'start-age', when: [{ eq: 'start-age' }], then: { value: 14 } },
    { id: 'interval-months', when: [{ eq: 'interval-months' }], then: { value: 12 } },
    // Youth in extended foster care keep annual checks until this age (0: no end age).
    { id: 'end-age', when: [{ eq: 'end-age' }], then: { value: 21 } },
    // The day of the month eligibility runs by itself (0: only when the administrator runs it).
    { id: 'auto-identify-day', when: [{ eq: 'auto-identify-day' }], then: { value: 1 } },
    // Days the family worker has to review the reports with the youth once received.
    { id: 'review-days', when: [{ eq: 'review-days' }], then: { value: 30 } },
  ],
};

export const CREDIT_CHECK_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'credit-bureau',
    label: 'Consumer reporting agency',
    values: [
      { key: 'equifax', label: 'Equifax' },
      { key: 'experian', label: 'Experian' },
      { key: 'transunion', label: 'TransUnion' },
    ],
  },
];

export const CREDIT_CHECK_WORKFLOWS = [CREDIT_CHECK] as const;
export const CREDIT_CHECK_RULES = [CREDIT_CHECK_PARAMETERS] as const;
