import { personMergeProvider } from '../../person/person.api.js';

const child = (table: string, label: string) => ({
  table: `finance.${table}`,
  column: 'child_person_id',
  label,
});

/**
 * Increment 158 (F5, person merge): the child of every finance record. Amounts, runs and approvals
 * do not change; the records follow the surviving child.
 */
export const FinancePersonMerge = personMergeProvider('finance', [
  child('placement_validation', 'placement validation'),
  child('payment', 'payment'),
  child('maintenance_adjustment', 'maintenance adjustment'),
  // Increment 272 (ADR-014): the guardianship or adoption subsidy agreement (its rate periods,
  // reviews, suspensions and changes follow through the agreement).
  child('subsidy_agreement', 'subsidy agreement'),
  // Increment 285: the subsidy payment lines (they replaced the dropped assistance payments).
  child('subsidy_payment', 'subsidy payment'),
  child('ancillary_payment', 'ancillary payment'),
  child('purchase_authorization', 'purchase authorization'),
  // Increment 169: the client of a receivable (S1 r145 Client ID / Client Name).
  { table: 'finance.receivable', column: 'client_person_id', label: 'receivable' },
]);
