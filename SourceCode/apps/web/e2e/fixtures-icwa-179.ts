import { PERSONS } from './fixtures-cps-ir';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';

/**
 * Increment 179 (MIFPA court records), synthetic: an open active-efforts period with one effort, a
 * deviation waiting for the court's finding, an expert witness due to testify, a voluntary consent,
 * an active emergency removal and a transfer review due.
 */
const caseId = SERVICE_CASE_IN_CARE.id;
const child = PERSONS.child.id;

export const ICWA_179_CODES: Record<string, { key: string; label: string }[]> = {
  'active-effort-element': [
    {
      key: 'tribal-guidance',
      label: "(4) The tribe's guidance sought on family structure, resources and barriers",
    },
    { key: 'natural-visits', label: '(10) Visits in a family home or other noninstitutional setting' },
  ],
  'active-efforts-adequacy': [{ key: 'adequate', label: 'Active efforts were made' }],
  'active-efforts-determined-by': [{ key: 'court', label: 'The court' }],
  'icwa-preference-temporary': [
    { key: 'extended-family', label: '(2) A member of the extended family' },
    { key: 'none', label: 'Outside the preferences' },
  ],
  'icwa-preference-permanency': [{ key: 'tribe-member', label: "(3) Other members of the child's tribe" }],
  'preference-good-cause': [
    { key: 'no-suitable-family', label: '(iv) A diligent search found no suitable preferred family' },
  ],
  'tribal-placement-input': [{ key: 'concur', label: 'Concurs' }],
  'qew-qualification': [
    { key: 'tribe-designated', label: 'Designated by the child’s tribe' },
    { key: 'rule-702', label: 'An expert under Minn. R. Evid. 702 with experience serving Indian families' },
  ],
  'qew-proceeding': [
    { key: 'placement', label: 'Foster care placement or temporary custody (clear and convincing)' },
  ],
  'emergency-end-reason': [{ key: 'returned', label: 'Returned to the parent or Indian custodian' }],
  'consent-by': [{ key: 'parent', label: 'Parent' }],
  'consent-type': [{ key: 'foster-care', label: 'Foster care placement' }],
  'consent-language': [
    { key: 'english', label: 'English' },
    { key: 'interpreted', label: 'Interpreted into a language the parent understood' },
  ],
};

export const ICWA_179_ROUTES: Record<string, unknown> = {
  [`/icwa/children/${child}/mifpa`]: {
    activeEfforts: {
      elements: ['tribal-guidance', 'natural-visits'],
      periods: [
        {
          id: '0199c000-0000-7000-8000-000000179p01',
          version: 0,
          caseId,
          periodFrom: '2026-09-01',
          periodTo: '2026-11-30',
          status: 'open',
          adequacy: null,
          determinedBy: null,
          determinedOn: null,
          efforts: ['0199c000-0000-7000-8000-000000179e01'],
          missingElements: ['natural-visits'],
        },
      ],
      efforts: [
        {
          id: '0199c000-0000-7000-8000-000000179e01',
          caseId,
          effortOn: '2026-10-10',
          element: 'tribal-guidance',
          description: 'SYN: asked the tribe about family supports',
          partners: 'SYN tribal ICWA designee',
          familyResponse: null,
          outcome: null,
          siblingGroupId: null,
        },
      ],
    },
    preferences: [
      {
        id: '0199c000-0000-7000-8000-000000179f01',
        version: 0,
        caseId,
        placedOn: '2026-10-05',
        proceeding: 'temporary',
        orderSource: 'state',
        tribeOrder: null,
        category: 'none',
        rank: null,
        searchOn: '2026-10-01',
        deviation: true,
        goodCause: 'no-suitable-family',
        courtFindingOn: null,
        tribalInput: null,
        tribalInputOn: null,
      },
    ],
    witnesses: [
      {
        id: '0199c000-0000-7000-8000-000000179w01',
        version: 0,
        caseId,
        fullName: 'SYN Expert Witness',
        qualification: 'tribe-designated',
        proceeding: 'placement',
        exceptionReason: null,
        testimonyOn: null,
        testimonySummary: null,
      },
    ],
    consents: [
      {
        id: '0199c000-0000-7000-8000-000000179c01',
        version: 0,
        caseId,
        consentingPersonId: PERSONS.parent.id,
        consentBy: 'parent',
        consentType: 'foster-care',
        consentOn: '2026-10-02',
        judge: 'SYN Judge',
        court: 'SYN District Court',
        explainedIn: 'english',
        status: 'executed',
        finalDecreeOn: null,
        withdrawnOn: null,
        childReturnedOn: null,
      },
    ],
  },
  [`/icwa/children/${child}/emergency`]: {
    proceedings: [
      {
        id: '0199c000-0000-7000-8000-000000179m01',
        version: 0,
        caseId,
        removedAt: '2026-10-28T15:00:00.000Z',
        imminentHarm: 'SYN: imminent physical harm',
        hearingDueAt: '2026-10-31T15:00:00.000Z',
        hearingHeldOn: null,
        endsBy: '2026-11-27',
        status: 'active',
        extendedOn: null,
        endedOn: null,
        endReason: null,
      },
    ],
    transferReviews: [
      {
        id: '0199c000-0000-7000-8000-000000179r01',
        version: 0,
        caseId,
        transferId: '0199c000-0000-7000-8000-0000000000t1',
        dueOn: '2026-12-20',
        status: 'due',
        heldOn: null,
      },
    ],
  },
  [`/icwa/children/${child}/compliance`]: {
    icwaStatus: 'reason-to-know',
    overdue: 1,
    timeline: [
      {
        key: 'emergency-hearing:m01',
        label: 'Emergency hearing (72 hours)',
        dueOn: '2026-10-31',
        status: 'overdue',
        ruleRef: 'Minn. Stat. 260.758 subd. 4',
      },
      {
        key: 'preference:f01',
        label: 'Court finding of good cause for the placement of 2026-10-05',
        dueOn: null,
        status: 'pending',
        ruleRef: 'Minn. Stat. 260.773 subd. 13',
      },
    ],
    activeEfforts: {
      periodFrom: '2026-09-01',
      periodTo: '2026-11-30',
      efforts: 1,
      missingElements: ['natural-visits'],
    },
    placement: { current: { category: 'none', proceeding: 'temporary', rank: null }, deviations: 1 },
    court: { witnesses: 1, testimony: 0, transfer: 'requested', emergencyActive: true },
    consents: { executed: 1, withdrawn: 0 },
  },
};
