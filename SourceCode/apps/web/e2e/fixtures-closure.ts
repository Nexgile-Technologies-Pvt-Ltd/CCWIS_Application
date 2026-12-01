import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { PERSONS } from './fixtures-cps-ir';

/**
 * Increment 156 (CJAMS Service Agreement grid, DECISION tab, case header and approval inbox
 * columns): synthetic service cases at each closure step, and inbox rows. No real data.
 */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

const agreement = {
  id: '0199c000-0000-7000-8000-0000000156a1',
  version: 2,
  agreementOn: iso(-20).slice(0, 10),
  signatureObtained: true,
  signedOn: iso(-20).slice(0, 10),
  familyMemberIds: [PERSONS.parent.id],
  collateral: null,
  collateralIds: [],
  caseAssociateId: 'syn-user-0003',
  caseAssociateName: 'SYN Case Associate',
  workerName: 'SYN Admin One',
  reason: 'SYN: the school asked for help after repeated absences.',
  status: 'approved',
  decisionNote: null,
  decidedByName: 'SYN Case Supervisor',
  approvedOn: iso(-18),
};

/** Worker view: one approved agreement, the four CJAMS checklist items, a child worker assigned. */
export const CASE_156_OPEN = {
  ...SERVICE_CASE_OPEN,
  id: '0199c000-0000-7000-8000-000000156001',
  caseNumber: 'SVC-26-00156',
  agreement,
  agreements: [agreement],
  closureRecordRequired: false,
  closureApproval: null,
  assignments: [
    {
      id: '0199c000-0000-7000-8000-0000001560w1',
      userId: 'syn-user-0004',
      userName: 'SYN Child Worker',
      responsibility: 'child',
      startedAt: iso(-9),
      endedAt: null,
      endReason: null,
    },
  ],
  closureChecks: [
    {
      key: 'no-open-custody',
      label: 'No child is still in the legal custody of the agency or another public agency',
      met: true,
      detail: 'None open',
    },
    {
      key: 'assessments-decided',
      label: 'No assessment is waiting for supervisor approval',
      met: true,
      detail: 'None waiting',
    },
    {
      key: 'persons-confirmed',
      label: 'Everyone on the case is confirmed',
      met: true,
      detail: '2 of 2 confirmed',
    },
    {
      key: 'service-logs-complete',
      label: 'Every service log has its actual start and end',
      met: true,
      detail: '1 complete',
    },
  ],
};

const closureRow = (status: string, extra: Record<string, unknown> = {}) => ({
  id: '0199c000-0000-7000-8000-0000001560d1',
  kind: 'casework.closure',
  title: 'Case closure · SVC-26-00157',
  recordId: '0199c000-0000-7000-8000-000000156002',
  submittedAt: iso(-1),
  submittedByName: 'SYN Admin One',
  submittedByRoles: ['Caseworker'],
  assignedToName: 'SYN Case Supervisor',
  status,
  decidedAt: null,
  decidedByName: null,
  note: null,
  details: { status: 'closed', recommendation: 'close-case', comments: 'SYN: the family met its goals.' },
  ...extra,
});

/** Supervisor view while the closure waits: the case reads "Open"; Approve / Denied on the tab. */
export const CASE_156_REVIEW = {
  ...CASE_156_OPEN,
  id: '0199c000-0000-7000-8000-000000156002',
  caseNumber: 'SVC-26-00157',
  status: 'closure-requested',
  statusLabel: 'Open',
  isFamilyWorker: false,
  availableActions: ['assign'],
  closureChecks: [],
  closureApproval: { id: '0199c000-0000-7000-8000-0000001560d1', version: 0 },
  decisions: [closureRow('pending')],
};

/** After approval: Closed / Close case, Closed On, RE-OPEN CASE. */
export const CASE_156_CLOSED = {
  ...CASE_156_REVIEW,
  id: '0199c000-0000-7000-8000-000000156003',
  caseNumber: 'SVC-26-00158',
  status: 'closed',
  statusLabel: 'Closed',
  closedAt: iso(0),
  closureDecision: 'close-case',
  closureApproval: null,
  availableActions: ['reopen'],
  assignments: [],
  decisions: [closureRow('approved', { decidedAt: iso(0), decidedByName: 'SYN Case Supervisor' })],
};

export const CLOSURE_STATUS_CODES = [{ key: 'closed', label: 'Closed' }];

export const STAFF = [
  { id: 'syn-user-0002', displayName: 'SYN Case Supervisor' },
  { id: 'syn-user-0003', displayName: 'SYN Case Associate' },
];

const columns = {
  caseNumber: 'SVC-26-00157',
  intakeNumber: 'IR-26-00157',
  headOfHousehold: 'SYN Parent',
  receivedAt: iso(-30),
  serviceType: 'In-home services',
  serviceSubType: 'Family preservation',
};

/** CJAMS CASE PENDING APPROVAL and ASSESSMENTS PENDING APPROVAL rows. */
export const APPROVALS_156 = [
  {
    id: 'ap-156-1',
    version: 0,
    kind: 'casework.closure',
    title: 'Case closure · SVC-26-00157',
    summary: 'Closed / Close case',
    submittedAt: iso(-1),
    dueAt: iso(2),
    ownSubmission: false,
    link: `/app/casework/cases/${CASE_156_REVIEW.id}`,
    group: 'case',
    event: 'Service case disposition review',
    submittedByName: 'SYN Admin One',
    assignedTo: 'syn-user-0001',
    assignedToMe: true,
    assignedToName: 'SYN Admin One',
    columns,
    reference: null,
    subType: null,
    comments: 'SYN: the family met its goals.',
  },
  {
    id: 'ap-156-2',
    version: 0,
    kind: 'casework.assessment',
    title: 'Safety Assessment · SVC-26-00157',
    summary: 'Result: safe',
    submittedAt: iso(-2),
    dueAt: iso(1),
    ownSubmission: false,
    link: `/app/casework/cases/${CASE_156_REVIEW.id}`,
    group: 'assessment',
    event: 'Assessment review',
    submittedByName: 'SYN Admin One',
    assignedTo: null,
    assignedToMe: false,
    assignedToName: null,
    columns,
    reference: null,
    subType: 'Safety Assessment',
    comments: null,
  },
];
