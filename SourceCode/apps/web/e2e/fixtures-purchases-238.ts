import { PURCHASES } from './fixtures-purchases';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';

/** Increment 238 (OOH-42..44, part B13): purchase authorization routing and approvals (synthetic). */
const base = PURCHASES.authorizations[0]!;

/** A saved request (SAVE, not yet sent) and one waiting for the case supervisor. */
export const PURCHASES_238 = {
  ...PURCHASES,
  authorizations: [
    {
      ...base,
      id: '0199c000-0000-7000-8000-000000238p01',
      service: 'SYN: day care fees',
      amountCents: 60_000,
      status: 'draft',
      levels: ['supervisor', 'fiscal', 'payment'],
      approvedLevels: 0,
      nextLevel: null,
      authorizationNumber: 'PA-26-02381',
      fiscalCategory: 'syn-1001',
      history: [],
      statusLabel: 'Saved, not sent',
      fundingStatus: 'Not started',
      paymentStatus: 'Not started',
      canDecide: false,
    },
    {
      ...base,
      id: '0199c000-0000-7000-8000-000000238p02',
      service: 'SYN: bus passes',
      amountCents: 9_900,
      status: 'submitted',
      levels: ['supervisor', 'fiscal', 'payment'],
      approvedLevels: 0,
      nextLevel: 'supervisor',
      authorizationNumber: 'PA-26-02382',
      fiscalCategory: 'syn-1002',
      history: [],
      statusLabel: 'Forwarded to case supervisor',
      fundingStatus: 'Not started',
      paymentStatus: 'Not started',
      canDecide: true,
    },
  ],
};

export const NEXT_FUNDING = {
  level: 'fiscal',
  approvers: [
    { id: '0199c000-0000-7000-8000-000000238u01', name: 'SYN Fiscal Worker One', unit: 'SYN Fiscal Team' },
    { id: '0199c000-0000-7000-8000-000000238u02', name: 'SYN Fiscal Worker Two', unit: 'SYN Fiscal Team' },
  ],
};
export const NEXT_PAYMENT = {
  level: 'payment',
  approvers: [{ id: '0199c000-0000-7000-8000-000000238u02', name: 'SYN Fiscal Worker Two', unit: null }],
};

const waiting = {
  caseId: SERVICE_CASE_IN_CARE.id,
  caseNumber: 'SVC-26-00238',
  vendor: 'SYN Family Services Co',
  vendorNumber: 'SYN-V-0072',
  service: 'SYN: bus passes',
  amountCents: 9_900,
  startOn: '2026-11-02',
  endOn: '2026-11-30',
  fiscalCategory: 'syn-1001',
  paymentMethod: null,
  justification: 'SYN: transport to the parenting class',
  supervisorNote: 'Please review this purchase authorization for the service in the case plan.',
  requestedBy: 'SYN Case Worker',
  assignedTo: null,
  assignedToName: null,
  canDecide: true,
};
/** The Funding approval and Payment approval sub-tabs. */
export const FUNDING_WAITING = [
  {
    ...waiting,
    id: '0199c000-0000-7000-8000-000000238p03',
    authorizationNumber: 'PA-26-02383',
    statusLabel: 'Forwarded to funding approval',
    fundingStatus: 'Pending',
    paymentStatus: 'Not started',
  },
];
export const PAYMENT_WAITING = [
  {
    ...waiting,
    id: '0199c000-0000-7000-8000-000000238p04',
    authorizationNumber: 'PA-26-02384',
    statusLabel: 'Forwarded to payment approval',
    fundingStatus: 'Approved',
    paymentStatus: 'Pending',
    assignedTo: '0199c000-0000-7000-8000-000000238u02',
    assignedToName: 'SYN Fiscal Worker Two',
  },
];

/** A purchase authorization in the approval inbox's finance tab (B13 columns). */
export const PA_INBOX_ROW = {
  id: 'ap-238-1',
  version: 0,
  kind: 'finance.purchase-authorization',
  group: 'finance',
  event: 'Purchase authorization',
  title: 'Purchase authorization (case supervisor) · SVC-26-00238',
  summary: 'SYN: bus passes · SYN Family Services Co · $99.00',
  submittedAt: '2026-11-04T15:00:00.000Z',
  submittedByName: 'SYN Case Worker',
  dueAt: '2026-11-07T15:00:00.000Z',
  ownSubmission: false,
  assignedTo: null,
  assignedToMe: false,
  assignedToName: null,
  reference: 'PA-26-02382',
  comments: null,
  subType: null,
  within: null,
  link: `/app/finance/cases/${SERVICE_CASE_IN_CARE.id}`,
  columns: {
    caseNumber: 'SVC-26-00238',
    intakeNumber: null,
    headOfHousehold: 'SYN Parent Purchase',
    receivedAt: '2026-10-01T15:00:00.000Z',
    serviceType: 'In-home services',
    serviceSubType: null,
  },
};
