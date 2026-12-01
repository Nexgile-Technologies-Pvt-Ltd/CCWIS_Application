const PROVIDER = '0199c000-0000-7000-8000-0000000060p1';
const RECEIVABLE = '0199c000-0000-7000-8000-0000000060a1';
export const ACCOUNT_PROVIDER = PROVIDER;

/** Increment 169: the receivable code tables. */
export const RECEIVABLE_CJAMS_CODES: Record<string, { key: string; label: string }[]> = {
  'collection-status': [
    { key: 'ar-balance-notice', label: 'AR Balance Notice' },
    { key: 'notice-1-sent', label: 'Notice 1 Sent' },
    { key: 'notice-2-sent', label: 'Notice 2 Sent' },
  ],
  'receivable-payment-type': [
    { key: 'ancillary-payment', label: 'Ancillary Payment' },
    { key: 'foster-care', label: 'Foster Care' },
  ],
  'ar-status': [
    { key: 'outstanding', label: 'Outstanding' },
    { key: 'write-off-request', label: 'Write-Off Request' },
    { key: 'collected', label: 'Collected' },
    { key: 'written-off', label: 'Written Off' },
  ],
};

/** Increment 169: a provider's accounts receivable, its search row, original payments, notices, trail. */
export const RECEIVABLE_ACCOUNT_MOCKS: Record<string, unknown> = {
  '/finance/receivables/providers': [
    {
      providerRefId: PROVIDER,
      externalId: 'SYN-PRV-0060',
      name: 'SYN Kinship Home Aspen',
      tinMasked: '•••-••-0060',
      mailCode: null,
      totalOverpaymentCents: 5_000,
      totalBalanceCents: 3_500,
      pendingApprovalCents: 0,
    },
  ],
  [`/finance/receivables/providers/${PROVIDER}/original-payments`]: [
    {
      type: 'ancillary-payment',
      id: '0199c000-0000-7000-8000-0000000047a2',
      caseId: '0199c000-0000-7000-8000-0000000000c1',
      clientPersonId: '0199c000-0000-7000-8000-0000000000p1',
      clientNumber: 'SYN-P-0001',
      clientName: 'SYN Rowan Fieldstone',
      paidOn: '2026-10-01',
      amountCents: 15_000,
      serviceFrom: '2026-09-01',
      serviceTo: '2026-09-30',
    },
  ],
  [`/finance/receivables/providers/${PROVIDER}`]: {
    provider: { id: PROVIDER, externalId: 'SYN-PRV-0060', name: 'SYN Kinship Home Aspen', county: null },
    // Increment 187 (FD 14 image 2 Provider Information).
    information: {
      payee: {
        vendorId: '0199c000-0000-7000-8000-000000187v01',
        vendorNumber: 'SYN-V-0060',
        tinMasked: '•••-••-0060',
        tinType: 'ein',
        address: 'SYN 60 Aspen Rd, Demo County',
        categories: ['placement', 'community'],
      },
      mailCode: null,
      currentPlacements: 1,
      paymentAddress: 'SYN 60 Aspen Rd, Demo County',
      categories: ['placement', 'community'],
      homePhone: null,
      workPhone: null,
      extension: null,
      fax: null,
    },
    summary: {
      totalOverpaymentCents: 5_000,
      totalBalanceCents: 3_500,
      pendingApprovalCents: 0,
      byType: [{ type: 'ancillary-payment', balanceCents: 3_500 }],
    },
    overpayments: [
      {
        id: RECEIVABLE,
        receivableNumber: 'AR-26-00001',
        clientNumber: 'SYN-P-0001',
        clientName: 'SYN Rowan Fieldstone',
        originalPaymentType: 'ancillary-payment',
        originalPaymentRef: 'SYN0A1B2',
        identifiedOn: '2026-10-01',
        overpaymentCents: 5_000,
        approvalStatus: 'Approved',
        serviceFrom: '2026-09-01',
        serviceTo: '2026-09-30',
        agingDays: 31,
        balanceCents: 3_500,
        collectedCents: 1_000,
        arStatus: 'outstanding',
        collectionStatus: 'notice-1-sent',
        collectionStatusOn: '2026-10-05',
        writeOffCents: 500,
        writeOffStatus: 'Approved',
        status: 'open',
        note: 'SYN: the clothing was returned to the store',
      },
    ],
    collections: [
      {
        id: '0199c000-0000-7000-8000-0000000060t1',
        receivableId: RECEIVABLE,
        receivableNumber: 'AR-26-00001',
        kind: 'receipt',
        amountCents: 1_000,
        receivedOn: '2026-10-05',
        method: 'check',
        reference: 'SYN-CHK-1',
        paymentType: 'ancillary-payment',
        status: 'posted',
        enteredBy: 'SYN Fiscal Worker',
      },
    ],
    writeOffs: [
      {
        id: '0199c000-0000-7000-8000-0000000073w1',
        receivableId: RECEIVABLE,
        submittedBy: 'SYN Fiscal Worker',
        submittedOn: '2026-10-06T15:00:00.000Z',
        approvedBy: 'SYN Fiscal Supervisor',
        approvedOn: '2026-10-07T15:00:00.000Z',
        amountCents: 500,
        status: 'Approved',
      },
    ],
    paymentPlans: [
      {
        id: '0199c000-0000-7000-8000-000000169pp1',
        receivableId: RECEIVABLE,
        option: 'monthly-amount',
        percent: 29,
        monthlyCents: 1_000,
        months: 4,
        startOn: '2026-11-01',
        endOn: '2027-03-01',
        reasons: null,
        status: 'active',
        enteredBy: 'SYN Fiscal Worker',
      },
    ],
  },
  [`/finance/receivables/${RECEIVABLE}/notices`]: [
    {
      template: 'overpayment-notice-1',
      title: 'Overpayment notice 1',
      body: 'Dear SYN Kinship Home Aspen,\n\nThe balance due is $35.00.',
      forCollectionStatus: true,
    },
  ],
  [`/finance/receivables/${RECEIVABLE}/audit-trail`]: [
    {
      at: '2026-10-05T15:00:00.000Z',
      by: 'SYN Fiscal Worker',
      record: 'Receivable',
      action: 'update',
      changes: [{ field: 'Collection status', from: 'ar-balance-notice', to: 'notice-1-sent' }],
    },
  ],
};
