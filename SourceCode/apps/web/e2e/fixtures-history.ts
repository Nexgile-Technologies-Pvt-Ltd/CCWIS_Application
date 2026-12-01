import { ACCOUNT_PROVIDER } from './fixtures-receivable-accounts';

/**
 * Increment 187 fixtures (FD 14 images 2, 12, 18, 23): the foster care rates, a client's payment
 * history and funding allocation, and a provider's payment history. Synthetic data only.
 */
export const HISTORY_CLIENT = '0199c000-0000-7000-8000-000000187c01';

export const HISTORY_CODES: Record<string, { key: string; label: string }[]> = {
  'board-rate-type': [{ key: 'room-board-clothing', label: 'Room & Board/Clothing' }],
  'provider-category': [
    { key: 'placement', label: 'Placement' },
    { key: 'vendor', label: 'Vendor (Paid Service)' },
    { key: 'community', label: 'Community (Non-Paid Service)' },
  ],
};

const RATE = {
  rateType: 'room-board-clothing',
  structure: 'foster-family-relative',
  minAge: 6,
  maxAge: 12,
  stipendCents: 0,
  differentialCents: 0,
};

const PAYMENTS = [
  {
    key: 'm-1',
    paymentNumber: 'PMT-26-00001',
    detailNumber: 'PD-26-00001',
    paymentType: 'maintenance',
    categoryCode: null,
    paymentDate: '2026-10-05',
    status: 'paid',
    checkStatus: 'returned',
    payee: 'SYN Kinship Home Aspen',
    providerRefId: ACCOUNT_PROVIDER,
    caseId: '0199c000-0000-7000-8000-000000000c02',
    childPersonId: HISTORY_CLIENT,
    serviceFrom: '2026-09-01',
    serviceTo: '2026-09-30',
    totalCents: 80_000,
    fundingSource: 'title-iv-e',
  },
  {
    key: 'p-1',
    paymentNumber: 'PMT-26-00004',
    detailNumber: null,
    paymentType: 'flex-fund',
    categoryCode: 'syn-1001',
    paymentDate: '2026-10-05',
    status: 'paid',
    checkStatus: null,
    payee: 'SYN Family Services Co',
    providerRefId: null,
    caseId: '0199c000-0000-7000-8000-000000000c02',
    childPersonId: HISTORY_CLIENT,
    serviceFrom: '2026-09-30',
    serviceTo: '2026-09-30',
    totalCents: 120_000,
    fundingSource: null,
  },
];

export const HISTORY_ROUTES: Record<string, unknown> = {
  '/finance/rates': {
    tableVersion: 2,
    rates: [
      {
        ...RATE,
        id: 'foster-family-relative-6-12-fy26',
        effectiveFrom: '2025-07-01',
        effectiveTo: null,
        monthlyRateCents: 82_080,
        dailyRateCents: 2_700,
        clothingAllowanceCents: 15_000,
        status: 'active',
      },
      {
        ...RATE,
        id: 'foster-family-relative-6-12-fy25',
        effectiveFrom: '2024-07-01',
        effectiveTo: '2025-06-30',
        monthlyRateCents: 79_040,
        dailyRateCents: 2_600,
        clothingAllowanceCents: 15_000,
        status: 'expired',
      },
    ],
  },
  [`/finance/clients/${HISTORY_CLIENT}/payments`]: {
    client: {
      id: HISTORY_CLIENT,
      clientId: 'P-26-00011',
      name: 'SYN Rowan Fieldstone',
      birthDate: '2016-04-02',
    },
    caseWorkers: [
      {
        caseId: '0199c000-0000-7000-8000-000000000c02',
        caseNumber: 'SVC-26-00002',
        caseStatus: 'open',
        caseWorkerId: '0199c000-0000-7000-8000-000000000u01',
        caseWorker: 'SYN Case Worker',
        phone: null,
        localDepartment: 'Demo County',
      },
    ],
    hidden: 1,
    payments: PAYMENTS,
  },
  [`/finance/clients/${HISTORY_CLIENT}/funding-allocations`]: {
    hidden: 0,
    federalPercent: 50,
    allocations: [
      {
        key: 'm-1',
        stampingDate: '2026-10-05',
        paymentDetailId: 'PD-26-00001',
        paymentDate: '2026-10-05',
        paymentType: 'maintenance',
        structure: 'foster-family-relative',
        fundingSource: 'title-iv-e',
        netCents: 80_000,
        federalCents: 40_000,
        stateCents: 40_000,
      },
    ],
  },
  [`/finance/providers/${ACCOUNT_PROVIDER}/payments`]: {
    provider: {
      id: ACCOUNT_PROVIDER,
      externalId: 'SYN-PRV-0060',
      name: 'SYN Kinship Home Aspen',
      payee: null,
    },
    hidden: 0,
    summary: [
      {
        paymentNumber: 'PMT-26-00001',
        paymentType: 'maintenance',
        paymentDate: '2026-10-05',
        count: 1,
        totalCents: 80_000,
      },
    ],
    payments: [PAYMENTS[0]],
  },
};
