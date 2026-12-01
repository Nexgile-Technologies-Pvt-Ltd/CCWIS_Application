/** Synthetic change packages for the configuration screens (moved from mock-api.ts at 400 lines). */
const version = (key: string, type: string, status = 'draft') => ({
  id: `syn-v-${key}`,
  type,
  key,
  versionNo: 1,
  status,
  effectiveFrom: status === 'effective' ? '2026-10-07' : null,
});

export const PACKAGES = [
  {
    id: '0199b7a0-0000-7000-8000-000000000001',
    version: 3,
    title: 'SYN case type: CPS',
    status: 'submitted',
    createdBy: 'syn-user-0002',
    submittedBy: 'syn-user-0002',
    approvedBy: null,
    approvalNote: null,
    versions: [
      version('synthetic.reporter-relationship', 'code-table'),
      version('synthetic.intake', 'workflow'),
    ],
    availableActions: ['return', 'approve'],
    links: {},
  },
  {
    id: '0199b7a0-0000-7000-8000-000000000002',
    version: 6,
    title: 'SYN allegation codes',
    status: 'promoted',
    createdBy: 'syn-user-0001',
    submittedBy: 'syn-user-0001',
    approvedBy: 'syn-user-0002',
    approvalNote: 'Checked against the synthetic test plan',
    versions: [version('synthetic.allegation-type', 'code-table', 'effective')],
    availableActions: [],
    links: {},
  },
];
