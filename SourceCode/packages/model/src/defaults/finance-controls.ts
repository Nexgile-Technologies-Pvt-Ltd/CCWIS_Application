import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 168 (finance fidelity, tier 1: controls and approval logic). Sources: Stage 1 regression
 * suite sheet Finance (S1) Fin014, Fin016, Fin018, Fin021, Fin022 and Functional Document 14 (FD 14)
 * images 3 and 11.
 */

/**
 * Reversing a posted receipt (S1 Fin021/Fin022, FD 14 image 3): the finance worker asks with a
 * coded reason and an amount (a part of the receipt or all of it) and sends it to a finance
 * supervisor; the balance goes back up only when the supervisor approves.
 */
export const RECEIPT_REVERSAL: WorkflowDefinition = {
  key: 'finance.receipt-reversal',
  version: 1,
  initial: 'requested',
  states: [
    { key: 'requested', label: 'Waiting for the finance supervisor' },
    { key: 'posted', label: 'Reversed', terminal: true },
    { key: 'returned', label: 'Denied', terminal: true },
  ],
  transitions: [
    {
      action: 'approve',
      from: ['requested'],
      to: 'posted',
      approval: { approverRoles: ['finance.payment.approve'] },
    },
    { action: 'return', from: ['requested'], to: 'returned', roles: ['finance.payment.approve'] },
  ],
};

/**
 * Finance adjustment limits (S1 Fin014 r113: "Adjustment amount can not be entered more than 15%
 * from the Payment Amount"). `ancillary-max-percent` caps an ancillary adjustment (a supplement or a
 * recovery) at that percent of the original payment; `ancillary-cap-scope` says whether the cap is
 * for each adjustment (`per-adjustment`, the product default) or for all adjustments of one payment
 * together (`cumulative`); the source does not say (open question Q168-2).
 * `ancillary-dates-reasons` lists the reasons for which the service start date is required too (the
 * service end date always is, FD 14 image 11).
 */
export const ADJUSTMENT_SETTINGS: DecisionTable = {
  key: 'finance.adjustment-settings',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['parameter'],
  outputs: ['value'],
  rules: [
    { id: 'ancillary-max-percent', when: [{ eq: 'ancillary-max-percent' }], then: { value: 15 } },
    { id: 'ancillary-cap-scope', when: [{ eq: 'ancillary-cap-scope' }], then: { value: 'per-adjustment' } },
    {
      id: 'ancillary-dates-reasons',
      when: [{ eq: 'ancillary-dates-reasons' }],
      then: { value: 'change-in-dates' },
    },
  ],
};

/**
 * Who a finance request goes to (S1 r116, r134, r150, r183: "Select the appropriate Finance
 * Supervisor Name from the list ... click the Assign button"). `pick-approver` = `required` (the
 * CJAMS behaviour) makes the finance worker name the finance supervisor for a manual receivable, a
 * write-off that needs approval, a receipt reversal and an ancillary adjustment; `optional` lets the
 * request go to the shared queue when nobody is named. A named supervisor decides it (or someone
 * allowed to decide for others, `workflow.approval.reassign`).
 */
export const APPROVAL_ROUTING: DecisionTable = {
  key: 'finance.approval-routing',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['parameter'],
  outputs: ['value'],
  rules: [{ id: 'pick-approver', when: [{ eq: 'pick-approver' }], then: { value: 'required' } }],
};

export const FINANCE_CONTROL_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    // S1 r112 and FD 14 image 11: Select, Change in Dates, Error Correction.
    key: 'ancillary-adjustment-reason',
    label: 'Why an ancillary payment is adjusted',
    values: [
      { key: 'change-in-dates', label: 'Change in Dates' },
      { key: 'error-correction', label: 'Error Correction' },
    ],
  },
  {
    // S1 r181: Select, Data Entry Error, NSF Notice.
    key: 'receipt-reversal-reason',
    label: 'Reason for reversal',
    values: [
      { key: 'data-entry-error', label: 'Data Entry Error' },
      { key: 'nsf-notice', label: 'NSF Notice' },
    ],
  },
];

export const FINANCE_CONTROL_WORKFLOWS = [RECEIPT_REVERSAL] as const;
export const FINANCE_CONTROL_RULES = [ADJUSTMENT_SETTINGS, APPROVAL_ROUTING] as const;
