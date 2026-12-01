import { PURCHASE_HISTORY } from './fixtures-finance-controls';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';

/** Purchase authorizations on the in-care case (increment 45): one authorized, one waiting. */
export const PURCHASES = {
  canRequest: true,
  // Increment 186 (FIN-PA-1): the case's service log entries (Service ID).
  serviceLogs: [
    {
      id: '0199c000-0000-7000-8000-000000186s01',
      service: 'SYN: tutoring',
      provider: 'SYN Learning Center',
      plannedStart: '2026-10-01',
    },
  ],
  // Increment 168: the vendor register and the fiscal supervisor's funding approval.
  canFund: true,
  // Increment 238 (OOH-42): the default supervisor note and Fiscal Category Code* on the request.
  defaultSupervisorNote: 'Please review this purchase authorization for the service in the case plan.',
  fiscalCategoryAtRequest: true,
  vendors: [
    {
      id: '0199c000-0000-7000-8000-000000000v72',
      legalName: 'SYN Family Services Co',
      vendorNumber: 'SYN-V-0072',
      address: 'SYN 1 Main St, Demo County',
    },
  ],
  planActions: [{ id: '0199c000-0000-7000-8000-0000000045a1', text: 'SYN: attend a weekly parenting group' }],
  authorizations: [
    {
      id: '0199c000-0000-7000-8000-0000000045p2',
      caseId: SERVICE_CASE_IN_CARE.id,
      childPersonId: null,
      planItemId: '0199c000-0000-7000-8000-0000000045a1',
      serviceLogId: '0199c000-0000-7000-8000-000000186s01',
      vendor: 'SYN Family Services Co',
      service: 'SYN: parenting class fees',
      amountCents: 250_000,
      neededOn: '2026-11-02',
      startOn: '2026-11-02',
      endOn: '2026-12-31',
      justification: 'SYN: the plan action needs the class fees paid',
      fiscalCategory: null,
      status: 'submitted',
      levels: ['supervisor', 'director', 'fiscal', 'payment'],
      approvedLevels: 2,
      nextLevel: 'fiscal',
      authorizationNumber: 'PA-26-00238',
      decisionNote: null,
      history: PURCHASE_HISTORY,
      // Increment 238 (OOH-44, part B13).
      statusLabel: 'Forwarded to funding approval',
      vendorNumber: 'SYN-V-0072',
      actualCents: 0,
      fundingStatus: 'Pending',
      paymentStatus: 'Not started',
      supervisorNote: 'Please review this purchase authorization for the service in the case plan.',
      paymentMethod: null,
      assignedToName: null,
      canDecide: true,
    },
    {
      id: '0199c000-0000-7000-8000-0000000045p1',
      caseId: SERVICE_CASE_IN_CARE.id,
      childPersonId: null,
      planItemId: null,
      serviceLogId: null,
      vendor: 'SYN Bus Pass Office',
      service: 'SYN: monthly bus pass',
      amountCents: 4_500,
      neededOn: null,
      status: 'approved',
      levels: ['supervisor'],
      approvedLevels: 1,
      nextLevel: null,
      authorizationNumber: 'PA-26-00001',
      decisionNote: null,
      startOn: null,
      endOn: null,
      justification: null,
      fiscalCategory: 'syn-1001',
      history: [],
      statusLabel: 'Approved',
      vendorNumber: null,
      actualCents: 4_500,
      fundingStatus: 'Not required',
      paymentStatus: 'Not required',
      canDecide: false,
    },
  ],
};

export const VENDOR_RUN = {
  id: '0199c000-0000-7000-8000-0000000000r3',
  version: 1,
  periodMonth: '2026-10-01',
  type: 'vendor',
  status: 'draft',
  paymentCount: 1,
  totalCents: 120_000,
  iveCents: 0,
  decisionNote: null,
  createdAt: '2026-10-10T11:00:00.000Z',
  payments: [],
  vendorPayments: [
    {
      id: '0199c000-0000-7000-8000-0000000046i1',
      vendor: 'SYN Family Services Co',
      invoiceNumber: 'SYN-INV-1',
      serviceOn: '2026-09-30',
      amountCents: 120_000,
      status: 'approved',
      authorizationNumber: 'PA-26-00002',
    },
  ],
};

/** Provider expenses (increment 47): one waiting for the finance review. */
export const ANCILLARY = {
  canRequest: true,
  payments: [
    {
      id: '0199c000-0000-7000-8000-0000000047a1',
      placementId: 'pl2',
      childPersonId: SERVICE_CASE_IN_CARE.removals[0]!.childPersonId,
      providerName: 'SYN Kinship Home Aspen',
      paymentType: 'clothing',
      fromOn: '2026-09-01',
      toOn: '2026-09-30',
      amountCents: 15_000,
      comments: 'SYN: school clothing for the new term.',
      status: 'submitted',
      levels: ['supervisor', 'review', 'fiscal'],
      approvedLevels: 1,
      nextLevel: 'review',
      decisionNote: null,
    },
  ],
};

export const ANCILLARY_CODES: Record<string, { key: string; label: string }[]> = {
  'ancillary-payment-type': [
    { key: 'clothing', label: 'Clothing allowance' },
    { key: 'respite', label: 'Respite care' },
    { key: 'child-care', label: 'Child care' },
  ],
  'receivable-reason': [
    { key: 'overpayment', label: 'Overpayment' },
    { key: 'unoffset-recovery', label: 'A recovery the payment run could not offset' },
  ],
  'receivable-write-off-reason': [
    { key: 'uncollectible', label: 'Uncollectible after collection efforts' },
    { key: 'cost-to-collect', label: 'Costs more to collect than is owed' },
  ],
  'receipt-method': [
    { key: 'check', label: 'Check' },
    { key: 'eft', label: 'Electronic transfer' },
  ],
  'adjustment-reason': [
    { key: 'overpaid', label: 'The provider was paid too much' },
    { key: 'underpaid', label: 'The provider was paid too little' },
  ],
};

/** Increment 60: a receivable raised by a run, partly collected by a receipt; increment 73: a  write-off. */
export const RECEIVABLES = {
  payees: [{ id: '0199c000-0000-7000-8000-0000000060p1', name: 'SYN Kinship Home Aspen' }],
  receivables: [
    {
      id: '0199c000-0000-7000-8000-0000000060a1',
      receivableNumber: 'AR-26-00001',
      providerName: 'SYN Kinship Home Aspen',
      providerRefId: '0199c000-0000-7000-8000-0000000060p1',
      originalPaymentType: 'ancillary-payment',
      collectionStatus: 'notice-1-sent',
      source: 'run-shortfall',
      reason: 'unoffset-recovery',
      note: 'Recoveries settled by the payment run exceed what it pays the provider.',
      originalCents: 5_000,
      balanceCents: 3_500,
      status: 'open',
      decisionNote: null,
      createdAt: '2026-10-01T15:00:00Z',
      collections: [
        {
          id: '0199c000-0000-7000-8000-0000000060t1',
          kind: 'receipt',
          amountCents: 1_000,
          receivedOn: '2026-10-05',
          method: 'check',
          reference: 'SYN-CHK-1',
          status: 'posted',
          reason: null,
          note: null,
          decisionNote: null,
        },
        {
          id: '0199c000-0000-7000-8000-0000000073w1',
          kind: 'write-off',
          amountCents: 500,
          receivedOn: '2026-10-06',
          method: 'write-off',
          reference: null,
          status: 'posted',
          reason: 'cost-to-collect',
          note: 'SYN costs more to collect than is owed',
          decisionNote: null,
        },
      ],
    },
  ],
};

export const ANCILLARY_RUN = {
  ...VENDOR_RUN,
  id: '0199c000-0000-7000-8000-0000000000r4',
  type: 'ancillary',
  totalCents: 15_000,
  vendorPayments: [],
  ancillaryAdjustments: [
    {
      id: '0199c000-0000-7000-8000-0000000048d2',
      providerName: 'SYN Kinship Home Aspen',
      reason: 'overpaid',
      amountCents: -2_000,
      status: 'approved',
    },
  ],
  ancillaryPayments: [
    {
      id: '0199c000-0000-7000-8000-0000000047a2',
      providerName: 'SYN Kinship Home Aspen',
      paymentType: 'clothing',
      fromOn: '2026-09-01',
      toOn: '2026-09-30',
      amountCents: 15_000,
      status: 'approved',
    },
  ],
};
