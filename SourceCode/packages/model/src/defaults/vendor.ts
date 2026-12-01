import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Payment vendors (Minnesota RFP flow `mn-wf-vendor-registration`; increment 71; D-4 to D-6). The
 * finance worker registers a vendor; the fiscal supervisor approves it, which requests its statewide
 * vendor number (`finance.Vendor.NumberRequested`, for the SWIFT interface later); with the number
 * recorded the vendor is active and can be paid. A vendor can be deactivated and reactivated.
 */
export const VENDOR_WORKFLOW: WorkflowDefinition = {
  key: 'finance.vendor',
  version: 1,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Being registered' },
    { key: 'submitted', label: 'Waiting for the fiscal supervisor' },
    { key: 'pending-number', label: 'Waiting for the statewide vendor number' },
    { key: 'active', label: 'Active' },
    { key: 'inactive', label: 'Inactive' },
  ],
  transitions: [
    { action: 'submit', from: ['draft'], to: 'submitted', roles: ['finance.vendor.use'] },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'pending-number',
      approval: { approverRoles: ['finance.payment.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'draft', roles: ['finance.payment.approve'] },
    { action: 'record-number', from: ['pending-number'], to: 'active', roles: ['finance.vendor.use'] },
    { action: 'deactivate', from: ['active'], to: 'inactive', roles: ['finance.vendor.use'] },
    { action: 'reactivate', from: ['inactive'], to: 'active', roles: ['finance.vendor.use'] },
  ],
};

export const VENDOR_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'vendor-tin-type',
    label: 'Taxpayer identification number type',
    values: [
      { key: 'ein', label: 'Employer identification number (EIN)' },
      { key: 'ssn', label: 'Social security number (sole proprietor)' },
    ],
  },
  {
    // Increment 187 (FD 14 image 2 Provider Category, several allowed; M2 mn-vendor-registry).
    key: 'provider-category',
    label: 'Provider category',
    values: [
      { key: 'placement', label: 'Placement' },
      { key: 'vendor', label: 'Vendor (Paid Service)' },
      { key: 'community', label: 'Community (Non-Paid Service)' },
    ],
  },
];

/** Increment 71: the finance worker registers; the fiscal supervisor approves and may reveal tax ids. */
export const VENDOR_WORKER_GRANTS: readonly [string, 'read' | 'use'][] = [
  ['finance.vendor.read', 'read'],
  ['finance.vendor.use', 'use'],
];
export const VENDOR_SUPERVISOR_GRANTS: readonly [string, 'read' | 'use'][] = [
  ['finance.vendor.read', 'read'],
  ['finance.vendor.tin-reveal', 'use'],
];

/**
 * Increment 72 (FR8.21): whether a purchase payment must name an active vendor. Version 2 (increment
 * 77, Q72-1): `require-provider-vendor`, whether board and ancillary runs pay only providers linked
 * to an active vendor with a statewide number (default `no`). Version 3 (increment 187, FIN-VEN-7):
 * `payable-categories`, the provider categories a vendor is paid under; a vendor whose categories
 * are all outside it (Community, Non-Paid Service) is not paid. A vendor with no category is paid.
 */
export const VENDOR_SETTINGS: DecisionTable = {
  key: 'finance.vendor-settings',
  version: 3,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'require-vendor', when: [{ eq: 'require-vendor' }], then: { value: 'yes' } },
    { id: 'require-provider-vendor', when: [{ eq: 'require-provider-vendor' }], then: { value: 'no' } },
    { id: 'payable-categories', when: [{ eq: 'payable-categories' }], then: { value: 'placement,vendor' } },
  ],
};

export const VENDOR_WORKFLOWS = [VENDOR_WORKFLOW] as const;
export const VENDOR_RULES = [VENDOR_SETTINGS] as const;
