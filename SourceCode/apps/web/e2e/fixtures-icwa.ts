import { ICWA_179_CODES, ICWA_179_ROUTES } from './fixtures-icwa-179';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { PERSONS } from './fixtures-cps-ir';

/** ICWA record of the child in care (increment 16), synthetic. */
export const ICWA_VIEW = {
  childPersonId: PERSONS.child.id,
  reasonToKnow: true,
  inquiries: [
    {
      id: 'q1',
      askedOn: '2026-10-01',
      respondent: 'parent',
      respondentName: 'Jordan Testcase',
      response: 'reason-to-know',
      tribesNamed: ['syn-tribe-a'],
      note: null,
    },
  ],
  affiliations: [
    {
      id: 'a1',
      tribe: 'syn-tribe-a',
      status: 'claimed',
      source: 'SYN: parent at inquiry',
      effectiveOn: '2026-10-01',
      endedOn: null,
      reason: null,
    },
  ],
  determination: {
    id: 'd1',
    versionNo: 1,
    status: 'provisional',
    applies: true,
    tribe: 'syn-tribe-a',
    basis: 'SYN: parent reports membership',
    determinedOn: '2026-10-02',
    retroactiveReview: false,
    decisionNote: null,
    checks: [
      { key: 'inquiry-recorded', label: 'At least one inquiry recorded', met: true, detail: '1 recorded' },
      {
        key: 'tribe-when-applies',
        label: "The child's tribe when ICWA applies",
        met: true,
        detail: 'Recorded',
      },
    ],
  },
  notices: [
    {
      id: 'n1',
      caseId: '0199c000-0000-7000-8000-0000000000s3',
      hearingId: 'h2',
      hearingOn: '2026-10-20',
      status: 'sent',
      sentOn: '2026-10-05',
      method: 'registered-mail',
      recipients: [
        {
          id: 'r1',
          kind: 'tribe',
          name: 'syn-tribe-a',
          receivedOn: '2026-10-08',
          response: null,
          respondedOn: null,
        },
        {
          id: 'r2',
          kind: 'bia',
          name: 'Bureau of Indian Affairs regional office',
          receivedOn: null,
          response: null,
          respondedOn: null,
        },
      ],
    },
  ],
};

export const ICWA_CODES: Record<string, { key: string; label: string }[]> = {
  'icwa-respondent': [{ key: 'parent', label: 'Parent' }],
  'icwa-response': [{ key: 'reason-to-know', label: 'Reason to know the child is an Indian child' }],
  tribe: [{ key: 'syn-tribe-a', label: 'SYN Tribe A (synthetic)' }],
  'transfer-requester': [{ key: 'tribe', label: 'The tribe' }],
  'transfer-request-method': [{ key: 'written-motion', label: 'Written motion' }],
  'transfer-good-cause': [{ key: 'no-tribal-forum', label: 'The tribe has no tribal court or other forum' }],
  'disclosure-kind': [{ key: 'placement-record', label: 'Placement record (25 CFR 23.141)' }],
  'disclosure-content': [{ key: 'placements', label: 'Placement history and preference efforts' }],
  'disclosure-method': [{ key: 'secure-portal', label: 'Secure portal' }],
  'early-notice-event': [{ key: 'assessment', label: 'Family assessment or investigation' }],
  'early-notice-written': [{ key: 'email', label: 'Email' }],
  'transfer-outcome': [
    { key: 'transferred', label: 'Transferred to the tribal court' },
    { key: 'withdrawn', label: 'Request withdrawn' },
  ],
  'affiliation-status': [{ key: 'claimed', label: 'Claimed, not yet verified' }],
  'notice-method': [{ key: 'registered-mail', label: 'Registered mail, return receipt requested' }],
  'tribal-response': [{ key: 'will-intervene', label: 'The tribe will intervene' }],
};

/** Increment 22: a transfer request waiting for the court (written motion, increment 79). */
export const ICWA_TRANSFERS = [
  {
    id: '0199c000-0000-7000-8000-0000000000t1',
    caseId: SERVICE_CASE_IN_CARE.id,
    tribe: 'syn-tribe-a',
    requestedBy: 'tribe',
    requestedOn: '2026-09-20',
    objectedBy: null,
    objection: null,
    findingsOn: null,
    findingsHearingId: null,
    goodCauseToDeny: null,
    goodCauseReason: null,
    requestMethod: 'written-motion',
    findingsNote: null,
    status: 'requested',
    outcome: null,
    outcomeOn: null,
    note: null,
  },
];

/** Increment 79: records the tribe asked for, ready to share. */
export const ICWA_DISCLOSURES = [
  {
    id: '0199c000-0000-7000-8000-0000000079d1',
    caseId: SERVICE_CASE_IN_CARE.id,
    tribe: 'syn-tribe-a',
    kind: 'placement-record',
    contents: ['placements'],
    requestedOn: '2026-10-10',
    dueOn: '2026-10-24',
    status: 'approved',
    note: null,
    decisionNote: null,
    method: null,
    disclosedOn: null,
    dataAgreementRef: null,
  },
];

/** Increment 80: a MIFPA notice with the telephone call recorded and the written notice still due. */
export const ICWA_EARLY_NOTICES = [
  {
    id: '0199c000-0000-7000-8000-0000000080n1',
    caseId: SERVICE_CASE_IN_CARE.id,
    tribe: 'syn-tribe-a',
    event: 'assessment',
    eventAt: '2026-10-14T15:00:00.000Z',
    dueAt: '2026-10-15T15:00:00.000Z',
    phoneAt: '2026-10-14T18:00:00.000Z',
    phoneContact: 'SYN tribal ICWA designee',
    writtenAt: null,
    writtenMethod: null,
    status: 'due',
    late: null,
  },
];

// Increment 179: the MIFPA court-record code tables are served with the others.
Object.assign(ICWA_CODES, ICWA_179_CODES);

/** The ICWA routes beyond the child view: the tribe's disclosure request (increment 79) and MIFPA (179). */
export const ICWA_ROUTES: Record<string, unknown> = {
  [`/icwa/children/${PERSONS.child.id}/disclosures`]: ICWA_DISCLOSURES,
  ...ICWA_179_ROUTES,
};
