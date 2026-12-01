import { ADOPTION_STEPPER_RECOMMENDED } from './fixtures-adoption';

/**
 * Increment 283 (ADP4-23…ADP4-34): a finalised adoption on the Break the link stop, in each state of
 * the request. Synthetic data only.
 */
const BREAK_LINK = {
  planBeginOn: '2026-10-20',
  planningStatus: 'Approved',
  legallyFree: { met: true, tprParent1On: '2026-07-14', tprParent2On: '2026-07-14' },
  placement: {
    met: true,
    providerName: 'SYN Adoptive Home Willow',
    setting: 'pre-adoptive-home',
    beginOn: '2026-05-01',
    endOn: '2026-11-03',
    approvalStatus: 'Approved',
    removalStartOn: '2026-05-01',
    removalEndOn: '2026-11-03',
  },
  agreement: { met: true, signedOn: '2026-08-01', fromSubsidy: true },
  finalization: { met: true, enabled: true, finalizationOn: '2026-11-03' },
  courtOrderOn: null as string | null,
  status: 'none',
  statusLabel: 'Not submitted',
  note: null,
  submittedByName: null as string | null,
  submittedAt: null as string | null,
  decidedByName: null as string | null,
  decidedAt: null as string | null,
  checks: [],
  locked: false,
  waitingFor: [],
  editable: true,
  decision: null as { id: string; version: number } | null,
  canCreateCase: false,
  newName: null as { givenName: string; familyName: string } | null,
  adoptionCase: null as { id: string; caseNumber: string; createdOn: string | null } | null,
  records: [] as unknown[],
};

const RECORD = {
  planBeginOn: '2026-10-20',
  legallyFree: true,
  placement: true,
  agreement: true,
  finalized: true,
  caseCreatedOn: null as string | null,
  status: 'submitted',
  statusLabel: 'Waiting for the supervisor',
};

const stepper = (breakLink: typeof BREAK_LINK, breakStatus: string) => ({
  ...ADOPTION_STEPPER_RECOMMENDED,
  status: 'finalised',
  finalisedOn: '2026-11-03',
  disclosureStatus: 'approved',
  breakStatus,
  canWork: false,
  stops: ADOPTION_STEPPER_RECOMMENDED.stops.map((s) => ({
    ...s,
    done: s.key !== 'break-the-link',
    locked: false,
    waitingFor: [],
  })),
  pendingApprovals: [],
  breakLink,
});

/** The worker, nothing sent yet: "Add break link". */
export const BREAK_NEW = stepper(BREAK_LINK, 'none');

/** The supervisor the request waits for: View, then Approve or Return (D10: the same facts). */
export const BREAK_FOR_SUPERVISOR = stepper(
  {
    ...BREAK_LINK,
    courtOrderOn: '2026-11-03',
    status: 'submitted',
    statusLabel: 'Waiting for the supervisor',
    submittedByName: 'SYN Worker Lee',
    submittedAt: '2026-11-10T15:00:00Z',
    editable: false,
    decision: { id: '0199c000-0000-7000-8000-00000000a283', version: 1 },
    records: [RECORD],
  },
  'submitted',
);

/** Approved: the row is view-only; the family worker creates the adoption case (Q2). */
export const BREAK_APPROVED = stepper(
  {
    ...BREAK_LINK,
    courtOrderOn: '2026-11-03',
    status: 'approved',
    statusLabel: 'Approved',
    submittedByName: 'SYN Worker Lee',
    submittedAt: '2026-11-10T15:00:00Z',
    decidedByName: 'SYN Supervisor Park',
    decidedAt: '2026-11-11T15:00:00Z',
    editable: false,
    canCreateCase: true,
    newName: { givenName: 'Avery', familyName: 'Willow' },
    records: [{ ...RECORD, status: 'approved', statusLabel: 'Approved' }],
  },
  'approved',
);

export const ROUTE_OPTIONS = {
  workers: [
    {
      id: '0199c000-0000-7000-8000-00000000w001',
      displayName: 'SYN Worker Lee',
      workerType: 'Case worker',
      unit: 'Family Services 5',
      homeUnitId: null,
      caseLoad: 3,
      totalCases: 12,
      available: true,
      zipCode: null,
    },
    {
      id: '0199c000-0000-7000-8000-00000000w002',
      displayName: 'SYN Worker Moss',
      workerType: 'Case worker',
      unit: 'Adoption 2',
      homeUnitId: null,
      caseLoad: 7,
      totalCases: 40,
      available: true,
      zipCode: null,
    },
  ],
  newName: { givenName: 'Avery', familyName: 'Willow' },
};
