/**
 * Accounts payable fixtures (increments 46-59; increment 186: Payment ID, payee, check status, the
 * maintenance statement). Synthetic data only.
 */

const PAYEE = {
  vendorId: '0199c000-0000-7000-8000-000000186v01',
  vendorNumber: 'SYN-V-0072',
  tinMasked: '•••-••-0072',
  tinType: 'ein',
  address: 'SYN 1 Main St, Demo County',
};

export const PAYABLES_CODES: Record<string, { key: string; label: string }[]> = {
  'check-status': [
    { key: 'cancelled', label: 'Cancelled' },
    { key: 'interfaced', label: 'Interfaced' },
    { key: 'remailed', label: 'Remailed' },
    { key: 'returned', label: 'Returned' },
  ],
  'finance-payment-type': [
    { key: 'maintenance', label: 'Maintenance' },
    { key: 'subsidy', label: 'Subsidy (adoption or guardianship assistance)' },
    { key: 'ancillary', label: 'Ancillary' },
    { key: 'flex-fund', label: 'Ancillary / Flex Fund' },
    { key: 'adjustment', label: 'Adjustments' },
  ],
};

/** Purchase payments (increment 46): an authorization with one paid and one returned invoice. */
export const PURCHASE_PAYMENTS = [
  {
    id: '0199c000-0000-7000-8000-0000000046p1',
    caseId: '0199c000-0000-7000-8000-000000000c02',
    authorizationNumber: 'PA-26-00002',
    caseNumber: 'SVC-26-00002',
    clientId: 'P-26-00011',
    clientName: 'SYN Rowan Fieldstone',
    vendor: 'SYN Family Services Co',
    payee: PAYEE,
    mailCode: null,
    service: 'SYN: parenting class fees',
    startOn: '2026-09-01',
    endOn: '2026-12-31',
    amountCents: 250_000,
    remainingCents: 130_000,
    payments: [
      {
        id: '0199c000-0000-7000-8000-0000000046i1',
        paymentNumber: 'PMT-26-00004',
        paidOn: '2026-10-05',
        paymentType: 'flex-fund',
        costNotToExceedCents: 250_000,
        actualCostCents: 120_000,
        checkStatus: 'remailed',
        invoiceNumber: 'SYN-INV-1',
        invoiceOn: '2026-10-01',
        serviceOn: '2026-09-30',
        amountCents: 120_000,
        paymentMethod: 'check',
        status: 'paid',
        decisionNote: null,
      },
      {
        id: '0199c000-0000-7000-8000-0000000046i2',
        paymentNumber: 'PMT-26-00005',
        paidOn: null,
        paymentType: 'flex-fund',
        costNotToExceedCents: 250_000,
        actualCostCents: 50_000,
        checkStatus: null,
        invoiceNumber: 'SYN-INV-2',
        invoiceOn: '2026-10-02',
        serviceOn: '2026-10-01',
        amountCents: 50_000,
        status: 'returned',
        decisionNote: 'SYN: the invoice does not match the authorization.',
      },
    ],
  },
];

/** Paid ancillary payments (increment 48): one with an approved recovery waiting for a decision. */
export const PAID_ANCILLARY = {
  total: 1,
  page: 1,
  pageSize: 50,
  items: [
    {
      id: '0199c000-0000-7000-8000-0000000047a2',
      paymentNumber: 'PMT-26-00002',
      caseNumber: 'SVC-26-00002',
      clientId: 'P-26-00011',
      clientName: 'SYN Rowan Fieldstone',
      providerId: 'SYN-PRV-01',
      providerName: 'SYN Kinship Home Aspen',
      payee: PAYEE,
      mailCode: null,
      paymentType: 'clothing',
      fromOn: '2026-09-01',
      toOn: '2026-09-30',
      paidOn: '2026-10-05',
      checkStatus: null,
      amountCents: 15_000,
      offsetCents: 0,
      netCents: 10_000,
      adjustments: [
        {
          id: '0199c000-0000-7000-8000-0000000048d1',
          paymentNumber: 'PMT-26-00003',
          paidOn: null,
          manual: true,
          amountCents: -5_000,
          reason: 'overpaid',
          note: 'SYN: receipts came to less.',
          status: 'approved',
          decisionNote: null,
          serviceFrom: '2026-09-01',
          serviceTo: '2026-09-30',
          serviceStructure: 'clothing',
          reportable1099: false,
          type1099: 'not-applicable',
          pendingApproval: null,
        },
        {
          id: '0199c000-0000-7000-8000-0000000048d2',
          paymentNumber: null,
          paidOn: null,
          manual: true,
          amountCents: 1_000,
          reason: 'change-in-dates',
          note: 'SYN: two more days of clothing.',
          status: 'submitted',
          decisionNote: null,
          serviceFrom: '2026-09-01',
          serviceTo: '2026-09-30',
          serviceStructure: 'clothing',
          reportable1099: false,
          type1099: 'not-applicable',
          pendingApproval: { id: '0199c000-0000-7000-8000-000000186a01', version: 1 },
        },
      ],
    },
  ],
};

const LINE = {
  paymentNumber: 'PMT-26-00001',
  providerRefId: '0199c000-0000-7000-8000-0000000060p1',
  providerId: 'SYN-PRV-01',
  providerName: 'SYN Kinship Home Aspen',
  payee: PAYEE,
  mailCode: null,
  paymentType: 'maintenance',
  status: 'approved',
  checkStatus: 'returned',
  paidOn: '2026-10-05',
  caseNumber: 'SVC-26-00002',
  serviceFrom: '2026-09-01',
  serviceTo: '2026-09-30',
  days: 30,
  dailyRateCents: 2_700,
  fundingSource: 'title-iv-e',
  amountCents: 81_000,
};

/** Increment 59: an approved board payment with a recovery; 186: its Payment ID, offset and payee. */
export const PAID_MAINTENANCE = [
  {
    ...LINE,
    id: '0199c000-0000-7000-8000-0000000059a1',
    detailNumber: 'PD-26-00001',
    childName: 'SYN Rowan Fieldstone',
    clientId: 'P-26-00011',
    offsetCents: 1_000,
    netPaidCents: 80_000,
    netCents: 78_300,
    adjustments: [
      {
        id: '0199c000-0000-7000-8000-0000000059b1',
        amountCents: -2_700,
        reason: 'days',
        note: 'SYN: the child left a day early.',
        status: 'approved',
        decisionNote: null,
      },
    ],
  },
];

/** Increment 186 (S1 r91): the View Payment window of PMT-26-00001. */
export const MAINTENANCE_STATEMENT = {
  ...LINE,
  periodMonth: '2026-09-01',
  grossCents: 81_000,
  offsetCents: 1_000,
  netPaidCents: 80_000,
  hiddenLines: 0,
  lines: [
    {
      ...LINE,
      id: '0199c000-0000-7000-8000-0000000059a1',
      detailNumber: 'PD-26-00001',
      childName: 'SYN Rowan Fieldstone',
      clientId: 'P-26-00011',
      offsetCents: 1_000,
      netPaidCents: 80_000,
    },
  ],
};

export const PAYABLES_ROUTES: Record<string, unknown> = {
  '/finance/purchase-payments': PURCHASE_PAYMENTS,
  '/finance/ancillary-payments/paid': PAID_ANCILLARY,
  '/finance/maintenance-payments/paid': PAID_MAINTENANCE,
  '/finance/maintenance-payments/statements/PMT-26-00001': MAINTENANCE_STATEMENT,
};
