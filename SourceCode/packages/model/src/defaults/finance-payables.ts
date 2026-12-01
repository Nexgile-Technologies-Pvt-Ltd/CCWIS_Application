import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 186 (finance fidelity, accounts payable detail). Sources: Stage 1 regression suite sheet
 * Finance (S1) Fin012 r88-94 and Fin013 r97-103, Functional Document 14 (FD 14) images 6, 8, 11, 12
 * and 15.
 */

/**
 * Accounts payable settings. `check-status-reserved` lists the check statuses a finance worker
 * cannot set by hand: "Interfaced" is set by the accounting interface once it exists (D-8; S1 r94
 * lists it among the choices, the product keeps it for the interface, FIN-PAY-11/13).
 */
export const PAYABLES_SETTINGS: DecisionTable = {
  key: 'finance.payables-settings',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['parameter'],
  outputs: ['value'],
  rules: [
    { id: 'check-status-reserved', when: [{ eq: 'check-status-reserved' }], then: { value: 'interfaced' } },
  ],
};

export const FINANCE_PAYABLES_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    // S1 r94 and r103: Select, Cancelled, Interfaced, Remailed, Returned.
    key: 'check-status',
    label: 'Check status',
    values: [
      { key: 'cancelled', label: 'Cancelled' },
      { key: 'interfaced', label: 'Interfaced' },
      { key: 'remailed', label: 'Remailed' },
      { key: 'returned', label: 'Returned' },
    ],
  },
  {
    // FD 14 images 6, 12 and 15: Maintenance, Adoption Subsidy, Ancillary / Flex Fund, adjustments.
    key: 'finance-payment-type',
    label: 'Payment type',
    values: [
      { key: 'maintenance', label: 'Maintenance' },
      // Increment 285 (ADR-014): guardianship, not the retired kinship assistance.
      { key: 'subsidy', label: 'Subsidy (adoption or guardianship assistance)' },
      { key: 'ancillary', label: 'Ancillary' },
      { key: 'flex-fund', label: 'Ancillary / Flex Fund' },
      { key: 'adjustment', label: 'Adjustments' },
    ],
  },
];

export const FINANCE_PAYABLES_RULES = [PAYABLES_SETTINGS] as const;

/**
 * Increment 186 (FIN-PA-14; FD 14 image 8 documents grid) and 187 (FIN-AR-32): finance staff file and
 * read receipts, invoices and provider account documents. The product files them under the case
 * records category (open question Q186-4: a finance category of its own).
 */
export const FINANCE_DOCUMENT_GRANTS: readonly [string, 'read' | 'use'][] = [
  ['documents.document.read', 'read'],
  ['documents.document.upload', 'use'],
  ['documents.category-case-records.access', 'use'],
];
