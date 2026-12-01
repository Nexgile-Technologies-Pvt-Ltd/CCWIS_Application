/** Increment 168: the finance supervisors a request can be sent to (synthetic). */
export const FINANCE_APPROVERS = {
  required: true,
  approvers: [
    { id: '0199c000-0000-7000-8000-000000168u01', name: 'SYN Fiscal Supervisor', unit: 'SYN Fiscal Team' },
  ],
};

/** Increment 168: the finance control code tables (product defaults; synthetic fiscal categories). */
export const FINANCE_CONTROL_CODES: Record<string, { key: string; label: string }[]> = {
  'ancillary-adjustment-reason': [
    { key: 'change-in-dates', label: 'Change in Dates' },
    { key: 'error-correction', label: 'Error Correction' },
  ],
  'receipt-reversal-reason': [
    { key: 'data-entry-error', label: 'Data Entry Error' },
    { key: 'nsf-notice', label: 'NSF Notice' },
  ],
  'fiscal-category': [
    { key: 'syn-1001', label: 'SYN placeholder category 1001 (replace with the state chart of accounts)' },
    { key: 'syn-1002', label: 'SYN placeholder category 1002 (replace with the state chart of accounts)' },
  ],
  'pa-payment-method': [
    { key: 'check', label: 'Check' },
    { key: 'corporate-card', label: 'Corporate Card' },
    { key: 'manual-check', label: 'Manual Check' },
  ],
  'form-1099-type': [
    { key: 'not-applicable', label: 'Not Applicable' },
    { key: 'nec', label: '1099-NEC (nonemployee compensation)' },
  ],
};

/** Increment 168 (FD 14 image 8): the approval history of a purchase waiting for its funding approval. */
export const PURCHASE_HISTORY = [
  {
    at: '2026-10-20T14:00:00.000Z',
    forwardedFrom: 'SYN Case Worker',
    level: 'supervisor',
    levelLabel: 'case supervisor',
    decidedBy: 'SYN Case Supervisor',
    decidedAt: '2026-10-21T14:00:00.000Z',
    status: 'Approved',
    note: null,
  },
  {
    at: '2026-10-21T14:00:00.000Z',
    forwardedFrom: 'SYN Case Supervisor',
    level: 'manager',
    levelLabel: 'program manager',
    decidedBy: 'SYN Director',
    decidedAt: '2026-10-22T14:00:00.000Z',
    status: 'Approved',
    note: null,
  },
  {
    at: '2026-10-22T14:00:00.000Z',
    forwardedFrom: 'SYN Director',
    level: 'fiscal',
    levelLabel: 'fiscal supervisor',
    decidedBy: null,
    decidedAt: null,
    status: 'Pending',
    note: null,
  },
];
