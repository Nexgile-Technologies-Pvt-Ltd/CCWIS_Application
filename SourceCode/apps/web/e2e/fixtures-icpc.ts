import { SERVICE_CASE_IN_CARE } from './fixtures-removal';

/** ICPC requests (increment 49): a draft missing a document, and one sent to Wisconsin. */
const base = {
  caseId: SERVICE_CASE_IN_CARE.id,
  childPersonId: SERVICE_CASE_IN_CARE.removals[0]!.childPersonId,
  batchId: '0199c000-0000-7000-8000-0000000049b1',
  receivingState: 'WI',
  placementType: 'relative',
  resourceName: 'SYN Aunt Juniper',
  resourceAddress: 'SYN 1 Lake Rd, Madison WI',
  decisionOn: null,
  decisionNote: null,
  closedOn: null,
  closeReason: null,
  reopenCount: 0,
  // Increment 180.
  priority: false,
  priorityReason: null,
  priorityOrderOn: null,
  placementStatus: [],
  closureReason: null,
  closureSentOn: null,
};
const docs = (complete: number) =>
  ['form-100a', 'court-order', 'case-history', 'case-plan', 'financial-medical-plan'].map((key, i) => ({
    key,
    completedOn: i < complete ? '2026-10-08' : null,
    documentId: null,
  }));

export const ICPC_DRAFT = {
  ...base,
  id: '0199c000-0000-7000-8000-0000000049r1',
  requestNumber: 'ICPC-26-00001',
  status: 'draft',
  sentAt: null,
  sendCount: 0,
  communications: [],
  documents: docs(4),
};

export const ICPC_SENT = {
  ...base,
  id: '0199c000-0000-7000-8000-0000000049r2',
  requestNumber: 'ICPC-26-00002',
  status: 'sent',
  sentAt: '2026-10-09T15:00:00.000Z',
  sendCount: 1,
  communications: [
    {
      at: '2026-10-10T15:00:00.000Z',
      by: 'syn-user',
      direction: 'received',
      note: 'SYN: Wisconsin asked for school records.',
    },
  ],
  documents: docs(5),
  childName: 'SYN Rowan Removalfield',
  childBirthDate: '2019-03-03',
  caseNumber: 'SVC-26-00002',
};

/** Increment 180: a priority request (Regulation No. 7) the receiving state approved; the child is placed. */
export const ICPC_APPROVED = {
  ...ICPC_SENT,
  id: '0199c000-0000-7000-8000-0000000180r1',
  requestNumber: 'ICPC-26-00180',
  status: 'approved',
  decisionOn: '2026-10-20',
  decisionNote: 'SYN: approved by Wisconsin.',
  priority: true,
  priorityReason: 'young-child',
  priorityOrderOn: '2026-10-01',
  placementStatus: [{ status: 'placed', on: '2026-10-22', sentOn: '2026-10-23' }],
};
export const ICPC_VIEW = {
  canRequest: true,
  checklistBy: 'worker',
  requests: [ICPC_DRAFT, ICPC_SENT, ICPC_APPROVED],
};

/** Increment 61 (Q49-2): the agency has the administrator complete the checklist. */
export const ICPC_UNDER_REVIEW = {
  ...ICPC_SENT,
  id: '0199c000-0000-7000-8000-0000000061r1',
  requestNumber: 'ICPC-26-00005',
  status: 'under-review',
  sentAt: null,
  sendCount: 0,
  communications: [],
  documents: docs(3),
  checklistBy: 'administrator',
};
export const ICPC_ADMIN_LIST = [ICPC_UNDER_REVIEW, { ...ICPC_SENT, checklistBy: 'administrator' }];

export const ICPC_CODES: Record<string, { key: string; label: string }[]> = {
  // Increment 180.
  'icpc-priority-reason': [
    { key: 'young-child', label: 'The child is four or younger (with older siblings placed together)' },
  ],
  'icpc-placement-status': [
    { key: 'placed', label: 'Placement made' },
    { key: 'changed', label: 'Placement changed' },
  ],
  'icpc-closure-reason': [{ key: 'other', label: 'Other' }],
  'us-state': [
    { key: 'MN', label: 'Minnesota' },
    { key: 'WI', label: 'Wisconsin' },
  ],
  'icpc-placement-type': [
    { key: 'relative', label: 'Relative' },
    { key: 'residential', label: 'Residential facility' },
  ],
  'icpc-document': [
    { key: 'form-100a', label: 'ICPC-100A request form' },
    { key: 'court-order', label: 'Court order giving the agency jurisdiction' },
    { key: 'case-history', label: "The child's social and case history" },
    { key: 'case-plan', label: 'Current case plan' },
    { key: 'financial-medical-plan', label: 'Financial and medical plan' },
  ],
};

/** Incoming requests (increment 50): one waiting for assignment, one with its home study done. */
const incoming = {
  batchId: '0199c000-0000-7000-8000-0000000050b1',
  sendingState: 'WI',
  sendingReference: 'SYN-WI-4471',
  receivedOn: '2026-10-01',
  childFamilyName: 'Fieldstone',
  placementType: 'relative',
  resourceName: 'SYN Uncle Basil',
  resourceAddress: 'SYN 9 Pine St, Duluth MN',
  decisionOn: null,
  decisionNote: null,
  supervisionReports: [],
  closedOn: null,
  closeReason: null,
};
export const ICPC_INCOMING = [
  {
    ...incoming,
    id: '0199c000-0000-7000-8000-0000000050i1',
    requestNumber: 'ICPC-26-00003',
    childGivenName: 'SYN Ash',
    childBirthDate: '2017-02-02',
    status: 'received',
    assignedTo: null,
    assignedName: null,
    homeStudyOn: null,
    recommendation: null,
    recommendationNote: null,
  },
  {
    ...incoming,
    id: '0199c000-0000-7000-8000-0000000050i2',
    requestNumber: 'ICPC-26-00004',
    childGivenName: 'SYN Briar',
    childBirthDate: '2019-05-05',
    status: 'home-study-done',
    assignedTo: 'syn-user-0001',
    assignedName: 'SYN Case Worker',
    homeStudyOn: '2026-10-08',
    recommendation: 'approve',
    recommendationNote: 'SYN: the home is safe and suitable.',
  },
  // Increment 62: approved, with its courtesy-supervision case.
  {
    ...incoming,
    id: '0199c000-0000-7000-8000-0000000062i1',
    requestNumber: 'ICPC-26-00006',
    childGivenName: 'SYN Cedar',
    childBirthDate: '2016-06-06',
    status: 'approved',
    assignedTo: 'syn-user-0001',
    assignedName: 'SYN Case Worker',
    homeStudyOn: '2026-09-08',
    recommendation: 'approve',
    recommendationNote: 'SYN: the home is safe and suitable.',
    decisionOn: '2026-09-20',
    decisionNote: 'SYN: approved for placement.',
    serviceCaseId: '0199c000-0000-7000-8000-0000000062c1',
    caseNumber: 'SVC-26-00062',
  },
];

export const ICPC_SUPERVISORS = {
  courtesyCase: true,
  supervisors: [{ id: '0199c000-0000-7000-8000-0000000062u1', name: 'SYN Case Supervisor' }],
};
