import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Accounts receivable (reference flows `manual-ar` and `add-receipt-overpayment-collection-history`,
 * FD 14; increment 60, Q48-1). The reference names receivables, receipts and offsets but traces no
 * steps; these are the product team's. A manual receivable is approved by the fiscal supervisor; one
 * raised by a payment run (a recovery it could not offset) starts `pending` and opens when the run is
 * approved. An open receivable is collected by receipts and by offsets from later runs.
 *
 * Version 2 (increment 73, Q60-1): a receivable whose balance is written off ends `written-off`; a
 * reversed receipt (a returned check) reopens a collected or written-off receivable.
 *
 * Version 3 (increment 168, S1 Fin022): a reversal posts when the finance supervisor approves it, so
 * the supervisor reopens the receivable too.
 */
export const RECEIVABLE: WorkflowDefinition = {
  key: 'finance.receivable',
  version: 3,
  initial: 'submitted',
  states: [
    { key: 'pending', label: 'Raised by a payment run waiting for approval' },
    { key: 'submitted', label: 'Waiting for the fiscal supervisor' },
    { key: 'open', label: 'Open' },
    { key: 'returned', label: 'Returned', terminal: true },
    { key: 'collected', label: 'Collected', terminal: true },
    { key: 'cancelled', label: 'Cancelled with its run', terminal: true },
    { key: 'written-off', label: 'Written off', terminal: true },
  ],
  transitions: [
    {
      action: 'approve',
      from: ['submitted'],
      to: 'open',
      approval: { approverRoles: ['finance.payment.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['finance.payment.approve'] },
    { action: 'establish', from: ['pending'], to: 'open', roles: ['finance.payment.approve'] },
    { action: 'cancel', from: ['pending'], to: 'cancelled', roles: ['finance.payment.use'] },
    {
      action: 'collect',
      from: ['open'],
      to: 'collected',
      roles: ['finance.payment.use', 'finance.payment.approve'],
    },
    {
      action: 'write-off',
      from: ['open'],
      to: 'written-off',
      roles: ['finance.payment.use', 'finance.payment.approve'],
    },
    {
      action: 'reopen',
      from: ['collected', 'written-off'],
      to: 'open',
      roles: ['finance.payment.use', 'finance.payment.approve'],
    },
  ],
};

/**
 * Writing off part or all of an open receivable (increment 73, Q60-1). The finance worker asks. A
 * write-off above the agency's amount (`write-off-approval-cents` in `finance.receivable-settings`)
 * waits for the approver this workflow names, the fiscal supervisor by default; one at or below it
 * posts at once. An agency that wants every write-off approved sets the amount to 0.
 */
export const RECEIVABLE_WRITE_OFF: WorkflowDefinition = {
  key: 'finance.receivable-write-off',
  version: 1,
  initial: 'requested',
  states: [
    { key: 'requested', label: 'Waiting for the fiscal supervisor' },
    { key: 'posted', label: 'Written off', terminal: true },
    { key: 'returned', label: 'Returned', terminal: true },
  ],
  transitions: [
    { action: 'post', from: ['requested'], to: 'posted', roles: ['finance.payment.use'] },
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
 * How payment runs collect open receivables (increment 60). `offset` turns automatic offsets on;
 * `offset-percent` caps how much of what a run pays a provider is taken (Q60-2: the whole payment by
 * default). Version 2 (increment 73, Q60-1): `write-off-approval-cents`, the write-off amount above
 * which the fiscal supervisor approves.
 */
export const RECEIVABLE_SETTINGS: DecisionTable = {
  key: 'finance.receivable-settings',
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['parameter'],
  outputs: ['value'],
  rules: [
    { id: 'offset', when: [{ eq: 'offset' }], then: { value: 'yes' } },
    { id: 'offset-percent', when: [{ eq: 'offset-percent' }], then: { value: 100 } },
    { id: 'write-off-approval-cents', when: [{ eq: 'write-off-approval-cents' }], then: { value: 100_000 } },
  ],
};

export const RECEIVABLE_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'receivable-reason',
    label: 'Why a provider owes the agency',
    values: [
      { key: 'overpayment', label: 'Overpayment' },
      { key: 'unoffset-recovery', label: 'A recovery the payment run could not offset' },
      { key: 'duplicate', label: 'Duplicate payment' },
      { key: 'ineligible', label: 'Paid for a period the provider was not eligible' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'receivable-write-off-reason',
    label: 'Why a receivable is written off',
    values: [
      { key: 'uncollectible', label: 'Uncollectible after collection efforts' },
      { key: 'cost-to-collect', label: 'Costs more to collect than is owed' },
      { key: 'hardship', label: 'Provider hardship' },
      { key: 'agency-error', label: 'Agency error' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'receipt-method',
    label: 'How a payment was received',
    values: [
      { key: 'check', label: 'Check' },
      { key: 'eft', label: 'Electronic transfer' },
      { key: 'money-order', label: 'Money order' },
      { key: 'cash', label: 'Cash' },
      // Increment 169 (S1 r166 "From CCU", Maryland's Central Collection Unit): the state's own unit.
      { key: 'state-collections', label: 'From the state collections unit' },
    ],
  },
];

export const RECEIVABLE_WORKFLOWS = [RECEIVABLE, RECEIVABLE_WRITE_OFF] as const;
export const RECEIVABLE_RULES = [RECEIVABLE_SETTINGS] as const;
