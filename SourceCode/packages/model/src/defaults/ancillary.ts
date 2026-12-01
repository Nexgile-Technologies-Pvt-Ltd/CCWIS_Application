import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Ancillary payments (reference flow `ancillary-payment`, FD 14; increment 47): one-time or
 * incidental provider expenses outside the monthly board rate. The family worker requests; the case
 * supervisor approves the funding; the finance worker reviews; the fiscal supervisor approves, and
 * an ancillary payment run pays it. Unlike the reference (D-1555), every level checks the approver.
 */
export const ANCILLARY_PAYMENT: WorkflowDefinition = {
  key: 'finance.ancillary-payment',
  version: 1,
  initial: 'submitted',
  states: [
    { key: 'submitted', label: 'Waiting for approval' },
    { key: 'approved', label: 'Approved for payment' },
    { key: 'returned', label: 'Returned', terminal: true },
    { key: 'cancelled', label: 'Withdrawn', terminal: true },
    { key: 'paid', label: 'Paid', terminal: true },
  ],
  transitions: [
    {
      action: 'approve-supervisor',
      from: ['submitted'],
      to: 'submitted',
      approval: { approverRoles: ['finance.ancillary.approve-supervisor'] },
    },
    {
      action: 'approve-review',
      from: ['submitted'],
      to: 'submitted',
      approval: { approverRoles: ['finance.ancillary.review'] },
    },
    {
      action: 'approve-fiscal',
      from: ['submitted'],
      to: 'submitted',
      approval: { approverRoles: ['finance.payment.approve'] },
    },
    // The last level's approval releases it to the ancillary payment run.
    {
      action: 'issue',
      from: ['submitted'],
      to: 'approved',
      roles: ['finance.ancillary.approve-supervisor', 'finance.ancillary.review', 'finance.payment.approve'],
    },
    {
      action: 'return',
      from: ['submitted'],
      to: 'returned',
      roles: ['finance.ancillary.approve-supervisor', 'finance.ancillary.review', 'finance.payment.approve'],
    },
    { action: 'cancel', from: ['submitted'], to: 'cancelled', roles: ['finance.ancillary.use'] },
    { action: 'pay', from: ['approved'], to: 'paid', roles: ['finance.payment.approve'] },
  ],
};

/**
 * A supplement or recovery against a paid ancillary payment (reference flow
 * `ancillary-payment-adjustment`, FD 14; increment 48). The reference names the flow without steps;
 * these are the product team's: the finance worker enters it, the fiscal supervisor approves it, and
 * the next ancillary run settles it (a recovery offsets what the run pays).
 */
export const ANCILLARY_ADJUSTMENT: WorkflowDefinition = {
  key: 'finance.ancillary-adjustment',
  version: 1,
  initial: 'submitted',
  states: [
    { key: 'submitted', label: 'Waiting for the fiscal supervisor' },
    { key: 'approved', label: 'Approved, waiting for the ancillary run' },
    { key: 'returned', label: 'Returned', terminal: true },
    { key: 'settled', label: 'Settled', terminal: true },
  ],
  transitions: [
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['finance.payment.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['finance.payment.approve'] },
    { action: 'settle', from: ['approved'], to: 'settled', roles: ['finance.payment.approve'] },
  ],
};

/** The approval levels by amount, in order (reference: always all three). */
export const ANCILLARY_CHAIN: DecisionTable = {
  key: 'finance.ancillary-chain',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['amountCents'],
  outputs: ['levels'],
  rules: [{ id: 'all', when: [{ gte: 0 }], then: { levels: 'supervisor,review,fiscal' } }],
};

/**
 * A supplement or recovery against an approved maintenance (board) payment (increment 59, Q48-2):
 * the same steps as the ancillary adjustment, settled by the next maintenance run.
 */
export const MAINTENANCE_ADJUSTMENT: WorkflowDefinition = {
  ...ANCILLARY_ADJUSTMENT,
  key: 'finance.maintenance-adjustment',
  states: ANCILLARY_ADJUSTMENT.states.map((st) =>
    st.key === 'approved' ? { ...st, label: 'Approved, waiting for the maintenance run' } : st,
  ),
};

export const ANCILLARY_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'ancillary-payment-type',
    label: 'Ancillary payment type',
    values: [
      { key: 'clothing', label: 'Clothing allowance' },
      { key: 'school', label: 'School fees and supplies' },
      { key: 'activities', label: 'Extracurricular activities' },
      { key: 'transportation', label: 'Transportation' },
      { key: 'respite', label: 'Respite care' },
      // Increment 160: calculated from the child-care rate tables (child-care.ts).
      { key: 'child-care', label: 'Child care' },
      { key: 'special-needs', label: 'Special needs or equipment' },
      { key: 'other', label: 'Other one-time expense' },
    ],
  },
  {
    key: 'adjustment-reason',
    label: 'Why a payment is adjusted',
    values: [
      { key: 'underpaid', label: 'The provider was paid too little' },
      { key: 'overpaid', label: 'The provider was paid too much' },
      { key: 'receipts', label: 'Receipts show a different cost' },
      { key: 'duplicate', label: 'The expense was paid twice' },
      // Increment 59: maintenance (board) payments.
      { key: 'days', label: 'The placement days changed' },
      { key: 'rate', label: 'The board rate changed' },
      { key: 'other', label: 'Other' },
    ],
  },
];

export const ANCILLARY_WORKFLOWS = [ANCILLARY_PAYMENT, ANCILLARY_ADJUSTMENT, MAINTENANCE_ADJUSTMENT] as const;
export const ANCILLARY_RULES = [ANCILLARY_CHAIN] as const;
