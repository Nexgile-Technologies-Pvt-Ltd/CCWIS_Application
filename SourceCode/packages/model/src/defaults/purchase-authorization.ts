import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

const PA_APPROVERS = [
  'finance.pa.approve-supervisor',
  'finance.pa.approve-manager',
  'finance.pa.approve-director',
  'finance.pa.approve-fiscal',
  // Increment 238: the payment approval level.
  'finance.payment.approve',
];

/**
 * Purchase authorization (flex fund) funding approval (reference FD 03 Vendor Authorization and
 * FD 14; increment 45). The chain of approval levels depends on the amount
 * (`finance.purchase-authorization-chain`). Each level's approvers are the workflow's approver roles
 * for its action. Version 2 (increment 168, S3 Fin004): the director level above $5,000.
 *
 * Version 3 (increment 238, OOH-42..44, part B13): the worker can SAVE a request first (`draft`,
 * so invoices can be uploaded) and send it later (`submit`); the payment approval is the chain's
 * last level (`approve-payment`, a fiscal supervisor other than the funding approver); any level
 * can Deny (`denied`, terminal) beside Return.
 */
export const PURCHASE_AUTHORIZATION: WorkflowDefinition = {
  key: 'finance.purchase-authorization',
  version: 3,
  initial: 'submitted',
  states: [
    { key: 'draft', label: 'Saved' },
    { key: 'submitted', label: 'Waiting for approval' },
    { key: 'approved', label: 'Approved', terminal: true },
    { key: 'returned', label: 'Returned', terminal: true },
    { key: 'denied', label: 'Denied', terminal: true },
    { key: 'cancelled', label: 'Cancelled', terminal: true },
  ],
  transitions: [
    { action: 'submit', from: ['draft'], to: 'submitted', roles: ['finance.pa.use'] },
    {
      action: 'approve-supervisor',
      from: ['submitted'],
      to: 'submitted',
      approval: { approverRoles: ['finance.pa.approve-supervisor'] },
    },
    {
      action: 'approve-manager',
      from: ['submitted'],
      to: 'submitted',
      approval: { approverRoles: ['finance.pa.approve-manager'] },
    },
    {
      action: 'approve-director',
      from: ['submitted'],
      to: 'submitted',
      approval: { approverRoles: ['finance.pa.approve-director'] },
    },
    {
      action: 'approve-fiscal',
      from: ['submitted'],
      to: 'submitted',
      approval: { approverRoles: ['finance.pa.approve-fiscal'] },
    },
    {
      action: 'approve-payment',
      from: ['submitted'],
      to: 'submitted',
      approval: { approverRoles: ['finance.payment.approve'] },
    },
    // The last level's approval completes the authorization.
    { action: 'issue', from: ['submitted'], to: 'approved', roles: PA_APPROVERS },
    { action: 'return', from: ['submitted'], to: 'returned', roles: PA_APPROVERS },
    { action: 'deny', from: ['submitted'], to: 'denied', roles: PA_APPROVERS },
    { action: 'cancel', from: ['draft', 'submitted'], to: 'cancelled', roles: ['finance.pa.use'] },
  ],
};

/**
 * The approval levels by amount, in order. Version 2 (increment 168, S3 Fin004 test data, FD 14
 * image 8): every purchase has the fiscal supervisor's funding approval. Version 3 (increment 238,
 * OOH-43, product-owner question Q-A3, the video's default): under $1,000 the case supervisor, then
 * finance (funding approval, then payment approval); $1,000 or more the case supervisor, the agency
 * director, then finance. An agency adds levels (e.g. `manager`) or moves the threshold here.
 */
export const PURCHASE_AUTHORIZATION_CHAIN: DecisionTable = {
  key: 'finance.purchase-authorization-chain',
  version: 3,
  hitPolicy: 'FIRST',
  inputs: ['amountCents'],
  outputs: ['levels'],
  rules: [
    {
      id: 'under-1000',
      when: [{ between: [0, 99_999] as [number, number] }],
      then: { levels: 'supervisor,fiscal,payment' },
    },
    { id: 'from-1000', when: [{ gte: 100_000 }], then: { levels: 'supervisor,director,fiscal,payment' } },
  ],
};

/**
 * Increment 238 (OOH-42, OOH-44, part B13): what the request shows as its status, by workflow status
 * and the level it waits for. Labels are data: an agency renames them here.
 */
export const PURCHASE_AUTHORIZATION_STATUS: DecisionTable = {
  key: 'finance.purchase-authorization-status',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['status', 'level'],
  outputs: ['label'],
  rules: [
    { id: 'draft', when: [{ eq: 'draft' }, { any: true }], then: { label: 'Saved, not sent' } },
    ...(
      [
        ['supervisor', 'Forwarded to case supervisor'],
        ['manager', 'Forwarded to program manager'],
        ['director', 'Forwarded to agency director'],
        ['fiscal', 'Forwarded to funding approval'],
        ['payment', 'Forwarded to payment approval'],
      ] as const
    ).map(([level, label]) => ({
      id: `submitted-${level}`,
      when: [{ eq: 'submitted' }, { eq: level }],
      then: { label },
    })),
    { id: 'submitted', when: [{ eq: 'submitted' }, { any: true }], then: { label: 'Waiting for approval' } },
    { id: 'approved', when: [{ eq: 'approved' }, { any: true }], then: { label: 'Approved' } },
    { id: 'returned', when: [{ eq: 'returned' }, { any: true }], then: { label: 'Returned' } },
    { id: 'denied', when: [{ eq: 'denied' }, { any: true }], then: { label: 'Denied' } },
    { id: 'cancelled', when: [{ eq: 'cancelled' }, { any: true }], then: { label: 'Withdrawn' } },
  ],
};

/**
 * Increment 238 (OOH-42): request settings, by `setting`. `default-supervisor-note` pre-fills the
 * note to the case supervisor; `fiscal-category-at-request` (`yes` | `no`) says whether the worker
 * picks the Fiscal Category Code* on the request (the video) or finance sets it at funding approval.
 */
export const PURCHASE_AUTHORIZATION_SETTINGS: DecisionTable = {
  key: 'finance.purchase-authorization-settings',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    {
      id: 'default-supervisor-note',
      when: [{ eq: 'default-supervisor-note' }],
      then: { value: 'Please review this purchase authorization for the service in the case plan.' },
    },
    {
      id: 'fiscal-category-at-request',
      when: [{ eq: 'fiscal-category-at-request' }],
      then: { value: 'yes' },
    },
  ],
};

/**
 * A vendor's invoice paid against an approved purchase authorization (reference flow
 * `pa-payment-approval`, FD 14; increment 46). The reference names the flow without steps; these are
 * the product team's: the finance worker enters the invoice, the fiscal supervisor approves it, and
 * a vendor payment run pays it.
 */
export const PA_PAYMENT: WorkflowDefinition = {
  key: 'finance.pa-payment',
  // Version 2 (increment 54, Q46-1): levels by amount (`finance.pa-payment-chain`).
  version: 2,
  initial: 'submitted',
  states: [
    { key: 'submitted', label: 'Waiting for approval' },
    { key: 'approved', label: 'Approved for payment' },
    { key: 'returned', label: 'Returned', terminal: true },
    { key: 'paid', label: 'Paid', terminal: true },
  ],
  transitions: [
    {
      action: 'approve-fiscal',
      from: ['submitted'],
      to: 'submitted',
      approval: { approverRoles: ['finance.payment.approve'] },
    },
    {
      action: 'approve-manager',
      from: ['submitted'],
      to: 'submitted',
      approval: { approverRoles: ['finance.pa.approve-manager'] },
    },
    // The last level's approval releases it to the vendor run.
    {
      action: 'issue',
      from: ['submitted'],
      to: 'approved',
      roles: ['finance.payment.approve', 'finance.pa.approve-manager'],
    },
    {
      action: 'return',
      from: ['submitted'],
      to: 'returned',
      roles: ['finance.payment.approve', 'finance.pa.approve-manager'],
    },
    // The vendor payment run's approval pays it.
    { action: 'pay', from: ['approved'], to: 'paid', roles: ['finance.payment.approve'] },
  ],
};

/** Who approves a vendor invoice, by amount (Q46-1): from $1,000 the program manager too. */
export const PA_PAYMENT_CHAIN: DecisionTable = {
  key: 'finance.pa-payment-chain',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['amountCents'],
  outputs: ['levels'],
  rules: [
    { id: 'under-1000', when: [{ between: [0, 99_999] as [number, number] }], then: { levels: 'fiscal' } },
    { id: 'from-1000', when: [{ gte: 100_000 }], then: { levels: 'fiscal,manager' } },
  ],
};

/**
 * Increment 168 (FD 14 images 1 and 8). The fiscal category code is the state's chart of accounts
 * (the Maryland values in the screenshots are examples only), so the product ships synthetic
 * placeholders an agency replaces (open question Q168-3). The payment method list is the CJAMS list
 * (S1 r47); the 1099 types other than "Not applicable" are the federal 1099 forms (Q168-4).
 */
export const PURCHASE_AUTHORIZATION_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'fiscal-category',
    label: 'Fiscal category code',
    // Increment 238 (Q-A6): generic placeholders an agency replaces with its chart of accounts.
    values: [
      { key: 'child-care', label: 'Child care (for example discretionary day care)' },
      { key: 'transportation', label: 'Transportation' },
      { key: 'clothing', label: 'Clothing' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'pa-payment-method',
    label: 'Payment method',
    values: [
      { key: 'check', label: 'Check' },
      { key: 'corporate-card', label: 'Corporate Card' },
      { key: 'manual-check', label: 'Manual Check' },
    ],
  },
  {
    key: 'form-1099-type',
    label: '1099 type',
    values: [
      { key: 'not-applicable', label: 'Not Applicable' },
      { key: 'nec', label: '1099-NEC (nonemployee compensation)' },
      { key: 'misc', label: '1099-MISC (miscellaneous information)' },
    ],
  },
];

export const PURCHASE_AUTHORIZATION_WORKFLOWS = [PURCHASE_AUTHORIZATION, PA_PAYMENT] as const;
export const PURCHASE_AUTHORIZATION_RULES = [
  PURCHASE_AUTHORIZATION_CHAIN,
  PA_PAYMENT_CHAIN,
  PURCHASE_AUTHORIZATION_STATUS,
  PURCHASE_AUTHORIZATION_SETTINGS,
] as const;
