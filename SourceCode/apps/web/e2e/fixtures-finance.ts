/** Placement validations and a maintenance run (increment 14), synthetic. */
export const VALIDATIONS = [
  {
    id: 'v1',
    version: 1,
    caseId: '0199c000-0000-7000-8000-0000000000s3',
    caseNumber: 'SVC-26-00003',
    childName: 'Avery Testcase',
    providerName: 'SYN Kinship Home Aspen',
    status: 'validated',
    serviceFrom: '2026-09-01',
    serviceTo: '2026-09-30',
    days: 30,
    exceptions: [],
  },
  {
    id: 'v2',
    version: 1,
    caseId: '0199c000-0000-7000-8000-0000000000s3',
    caseNumber: 'SVC-26-00003',
    childName: 'Jordan Testcase',
    providerName: 'SYN Group Home Delta',
    status: 'exception',
    serviceFrom: '2026-09-10',
    serviceTo: '2026-09-30',
    days: 21,
    exceptions: [
      { rule: 'rate', message: 'No board rate for this setting (paid by provider contract or not paid)' },
    ],
  },
];

export const PAYMENT_RUN = {
  id: '0199c000-0000-7000-8000-0000000000r1',
  version: 2,
  periodMonth: '2026-09-01',
  type: 'maintenance',
  status: 'draft',
  paymentCount: 1,
  totalCents: 81000,
  iveCents: 81000,
  decisionNote: null,
  createdAt: '2026-10-02T10:00:00.000Z',
  payments: [
    {
      id: 'p1',
      childName: 'Avery Testcase',
      providerName: 'SYN Kinship Home Aspen',
      serviceFrom: '2026-09-01',
      serviceTo: '2026-09-30',
      days: 30,
      dailyRateCents: 2700,
      amountCents: 81000,
      fundingSource: 'title-iv-e',
      status: 'draft',
    },
  ],
};

/**
 * A subsidy run with one guardianship rate-period line (increment 273; it replaced the assistance run
 * in increment 285), synthetic.
 */
export const SUBSIDY_RUN_SEP = {
  id: '0199c000-0000-7000-8000-0000000000r2',
  version: 1,
  periodMonth: '2026-09-01',
  type: 'subsidy',
  status: 'draft',
  paymentCount: 2,
  // Increment 141: one payment of a restricted case is counted but not shown.
  hidden: { payments: 1, other: 0 },
  totalCents: 53333,
  iveCents: 0,
  decisionNote: null,
  createdAt: '2026-10-02T11:00:00.000Z',
  payments: [],
  subsidyPayments: [
    {
      id: 'SYN-sp-9',
      agreementId: 'SYN-agr-9',
      program: 'guardianship',
      childName: 'SYN Child Rowan',
      providerName: 'SYN Relative Birch',
      paymentNumber: 'PAY-0000091',
      detailNumber: 'PD-0000191',
      periodMonth: '2026-09-01',
      serviceFrom: '2026-09-11',
      serviceTo: '2026-09-30',
      days: 20,
      monthlyCents: 80000,
      dailyRateCents: 2630,
      amountCents: 53333,
      fundingSource: 'state',
      status: 'draft',
    },
  ],
};
