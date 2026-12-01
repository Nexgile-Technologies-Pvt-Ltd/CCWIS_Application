import { PROVIDERS, SERVICE_CASE_IN_CARE } from './fixtures-removal';

/**
 * Increment 243 (spec part B, B6): synthetic search results, the categories panel, the review of a
 * placement and its approval item. Synthetic only (SYN names, 555-01xx phones, made-up ids).
 */
export const VACANCY =
  'Selected provider "SYN Foster Home Full" doesn\'t have enough vacancy to accommodate the child/children. Please check with the provider resource worker for any additional question';
export const KIN_NOT_APPROVED =
  'This is a Kinship Provider, and the child you have selected is not approved to be placed here. Please search again and select a different provider.';

export const CATEGORY_INFO = [
  { key: 'kinship-care', label: 'Kinship care: the child lives with a relative or a close family friend.' },
  { key: 'resource-home', label: 'Regular or traditional foster care: a licensed resource home.' },
  {
    key: 'treatment-foster-care',
    label: 'Treatment foster care: a resource home with added therapeutic support.',
  },
  { key: 'group-residential', label: 'Group home or residential treatment centre.' },
  {
    key: 'least-restrictive',
    label:
      'Choose the least restrictive placement that meets the child’s needs, as close as possible to the home community.',
  },
];

export const PROVIDER_CATEGORIES = [
  { key: 'resource-home', label: 'Resource home' },
  { key: 'kinship-home', label: 'Kinship home' },
];

export const LOCATIONS = [
  { key: 'in-state', label: 'In this state' },
  { key: 'out-of-state', label: 'In another state' },
];

const row = <T extends Record<string, unknown>>(over: T) => ({
  type: 'foster-home',
  county: 'Demo County',
  agencyOffice: 'SYN North Office',
  address: '3 SYN Avenue, Demo City',
  phone: '555-0100',
  organizationName: 'SYN Family Services',
  primaryWorker: 'SYN Licensing Worker',
  available: 2,
  vacancy: 2,
  preferred: false,
  programName: null,
  placementStructures: ['regular-foster-care'],
  category: 'resource-home',
  kin: false,
  eligible: true,
  selectable: true,
  conditions: [],
  ...over,
});

/** Birch (preferred, placeable), Full (no vacancy), a kinship home that has not approved the child. */
export const SEARCH_ROWS = [
  row({
    providerId: PROVIDERS[1]!.id,
    externalId: PROVIDERS[1]!.externalId,
    name: PROVIDERS[1]!.name,
    programName: 'SYN Resource Program',
    preferred: true,
  }),
  row({
    providerId: '0199c000-0000-7000-8000-0000000243f1',
    externalId: 'SYN-PRV-243F',
    name: 'SYN Foster Home Full',
    available: 0,
    vacancy: 0,
    eligible: false,
    selectable: false,
    conditions: [{ condition: 'no-capacity', blocks: true, exceptionAllowed: false, message: VACANCY }],
  }),
  row({
    providerId: '0199c000-0000-7000-8000-0000000243k1',
    externalId: 'SYN-PRV-243K',
    name: 'SYN Kinship Home Rowan',
    type: 'kin-home',
    kin: true,
    category: 'kinship-home',
    placementStructures: ['relative-foster-care'],
    eligible: false,
    selectable: false,
    conditions: [
      {
        condition: 'kinship-child-not-approved',
        blocks: true,
        exceptionAllowed: false,
        message: KIN_NOT_APPROVED,
      },
    ],
  }),
];

/** Increment 250's PLACEMENT DETAILS of Birch, with the structure it offers. */
export const BIRCH_DETAILS = { ...SEARCH_ROWS[0]! };

const inCare = SERVICE_CASE_IN_CARE.removals[0]!;
export const PLACEMENT_ID = '0199c000-0000-7000-8000-0000000243p1';

/** The supervisor's queue: one placement waiting for review. */
export const PLACEMENT_APPROVAL = {
  id: 'ap-243-1',
  version: 2,
  kind: 'casework.placement',
  title: 'Placement · SVC-26-00003',
  summary: 'SYN Foster Home Birch (Foster family home, non-relative)',
  submittedAt: '2026-11-04T14:00:00Z',
  dueAt: '2026-11-07T14:00:00Z',
  ownSubmission: false,
  link: `/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`,
  group: 'case',
  event: 'Placement review',
  submittedByName: 'SYN Case Worker',
  assignedTo: 'syn-user-0001',
  assignedToMe: true,
  assignedToName: 'SYN Admin One',
  subjectType: 'casework.placement',
  subjectId: PLACEMENT_ID,
};

export const PLACEMENT_REVIEW = {
  id: PLACEMENT_ID,
  caseId: SERVICE_CASE_IN_CARE.id,
  removalId: inCare.id,
  childPersonId: inCare.childPersonId,
  childName: 'Avery Testcase',
  type: 'placement',
  status: 'submitted',
  statusLabel: 'Sent for approval',
  provider: {
    externalId: PROVIDERS[1]!.externalId,
    name: PROVIDERS[1]!.name,
    organizationName: 'SYN Family Services',
    address: '3 SYN Avenue, Demo City',
    phone: '555-0100',
    primaryWorker: 'SYN Licensing Worker',
    programName: 'SYN Resource Program',
  },
  referralSentOn: '2026-11-04',
  description: null,
  startAt: '2026-11-04T13:30:00Z',
  endAt: null,
  outsideJurisdiction: false,
  location: 'in-state',
  jurisdiction: null,
  relationshipToChild: 'non-relative',
  structure: 'regular-foster-care',
  setting: 'foster-family-non-relative',
  responseAccepted: 'yes',
  declineReason: null,
  rateCategory: { category: 'basic', label: 'Basic board rate', period: 'day' },
  comments: 'SYN: accepted by phone.',
  justification: 'SYN: the closest licensed home to school.',
  exceptionReason: null,
  luggage: { had: 'yes' },
  exit: null,
  voidReason: null,
  decisionNote: null,
};
