import { PERSONS } from './fixtures-cps-ir';

/** An adoption in the pre-adoptive home, not yet finalised (increment 21), synthetic. */
const check = (key: string, label: string, met: boolean, detail: string) => ({ key, label, met, detail });

export const ADOPTION_PLACED = {
  id: '0199c000-0000-7000-8000-0000000000a1',
  version: 4,
  // Increment 178: the CJAMS planning steps and the TPR recommendation items.
  planning: null,
  tprRecommendation: [
    { key: 'tpr-order', label: 'Court order of TPR for parents', met: false, detail: 'Not yet' },
    {
      key: 'primary-adoption',
      label: 'Primary permanency plan is adoption',
      met: true,
      detail: 'From the records',
    },
  ],
  childPersonId: PERSONS.child.id,
  status: 'placed',
  diligentSearchOn: '2026-05-01',
  matchingReviewOn: '2026-05-10',
  recruitment: ['relative-search'],
  adoptiveProviderId: null,
  homeStudyApprovedOn: '2026-05-20',
  selectedOn: '2026-05-25',
  disclosureStatus: 'none',
  disclosureNote: null,
  disclosure: null,
  finalisedOn: null,
  withdrawnReason: null,
  checks: {
    match: [],
    place: [],
    finalise: [
      check(
        'legally-free',
        'Child legally free (every parent’s rights ended, no appeal)',
        false,
        '0 of 1 parents',
      ),
      check(
        'disclosure-approved',
        'Full disclosure to the family approved by the supervisor',
        false,
        'Not approved yet',
      ),
      check('supervision-period', 'At least 180 days in the pre-adoptive home', false, '40 days so far'),
      check('post-placement-visits', 'At least 3 post-placement visits with the child', false, '1 recorded'),
      check('decree-recorded', 'Adoption decree recorded in Court', false, 'Missing'),
    ],
  },
};

export const ADOPTION_DISCLOSURE_FORM = {
  definition: {
    key: 'casework.adoption-disclosure',
    version: 1,
    sections: [
      {
        key: 'disclosed',
        label: 'What was disclosed to the adoptive family',
        fields: [
          { key: 'health', label: 'Health and medical history', type: 'checkbox' },
          { key: 'disclosedOn', label: 'Date of the disclosure meeting', type: 'date', required: true },
          { key: 'disclosedTo', label: 'Who received the disclosure', type: 'text', required: true },
        ],
      },
    ],
  },
  version: 1,
};

export const ADOPTION_CODES: Record<string, { key: string; label: string }[]> = {
  'adoption-recruitment': [
    { key: 'relative-search', label: 'Diligent relative search' },
    { key: 'state-exchange', label: 'State adoption exchange' },
  ],
};

/** A finalised adoption whose link is about to be broken (increment 29), synthetic. */
export const ADOPTION_FINALISED = {
  ...ADOPTION_PLACED,
  status: 'finalised',
  finalisedOn: '2026-10-01',
  disclosureStatus: 'approved',
  breakStatus: 'none',
  breakCourtOrderOn: null,
  adoptiveGivenName: null,
  adoptiveFamilyName: null,
  breakNote: null,
  checks: {
    match: [],
    place: [],
    finalise: [],
    breakLink: [
      check('finalised', 'Adoption finalised', true, '2026-10-01'),
      check('removal-ended', 'Exit from care approved; the removal has ended', true, 'Ended'),
      check('court-order-recorded', 'Date of the adoption court order recorded', false, 'Missing'),
    ],
  },
};

/** Increment 270: one closing checklist item. */
const closingItem = (
  key: string,
  label: string,
  met: boolean,
  detail: string,
  flags: { required?: boolean; manual?: boolean; endsOnSave?: boolean } = {},
) => ({ key, label, met, detail, required: false, manual: false, endsOnSave: false, ...flags });

/** A guardianship in planning (increment 43), synthetic. */
export const GUARDIANSHIP_PLANNING = {
  id: '0199c000-0000-7000-8000-0000000000g1',
  // Increment 178: the CJAMS application, disclosure and closing checklists.
  documents: {
    // Increment 268: approved, so the disclosure that follows it is open (the step order).
    application: {
      status: 'approved',
      answers: { disclosedOn: '2026-08-20', disclosedTo: 'SYN Guardian Rowe' },
    },
    // Increment 184 (GAP-14): an approved disclosure reads back its saved answers.
    disclosure: {
      status: 'approved',
      answers: { disclosedOn: '2026-09-15', disclosedTo: 'SYN Guardian Rowe' },
    },
    // Increment 270 (GAP2-19, GAP3-9): the five items; the home study is the worker's tick.
    closing: {
      completedOn: null,
      homeStudyConfirmed: false,
      checks: [
        closingItem(
          'home-study',
          'Caregiver completed a comprehensive home study',
          false,
          'Tick when the home study is complete and its document is uploaded',
          { required: true, manual: true },
        ),
        closingItem(
          'court-award',
          'The caregiver is awarded custody and guardianship by the court in order to receive the assistance',
          true,
          '2026-09-20',
          { required: true },
        ),
        closingItem(
          'removals-ended',
          'All placements and removals have been end dated',
          false,
          'A removal or placement is still open',
          { required: true },
        ),
        closingItem('arrangements-ended', 'All living arrangements have been end-dated', true, 'None open'),
        closingItem(
          'logs-ended',
          'All service logs have been end-dated',
          false,
          '1 open: ended when the checklist is saved',
          { endsOnSave: true },
        ),
      ],
    },
  },
  childPersonId: PERSONS.child.id,
  status: 'planning',
  guardianProviderId: null,
  applicationOn: '2026-09-01',
  homeStudyOn: null,
  disclosureOn: null,
  finalisedOn: null,
  withdrawnReason: null,
  maritalStatus: null,
  relationship: [],
  jurisdiction: null,
  checks: [
    check(
      'placed-with-relative',
      'Placed with the guardian for at least 6 months',
      false,
      'Not placed with the guardian',
    ),
    check(
      'guardianship-goal',
      'Approved permanency plan with guardianship as a goal',
      false,
      'No approved plan',
    ),
    check('application', "The relative's signed application received", true, '2026-09-01'),
    check('court-order', 'Order of custody and guardianship recorded in Court', false, 'Missing'),
  ],
};

const step = (
  key: string,
  order: number,
  label: string,
  status: string,
  lockedReason: string | null = null,
) => ({
  key,
  order,
  label,
  status,
  available: status !== 'not-available',
  locked: !!lockedReason,
  lockedReason,
});

/**
 * Increment 268: the planning steps and rail of GUARDIANSHIP_PLANNING
 * (`GET casework/guardianships/:gid/steps`), synthetic.
 */
export const GUARDIANSHIP_STEPS = {
  guardianshipId: GUARDIANSHIP_PLANNING.id,
  caseId: '',
  childPersonId: PERSONS.child.id,
  status: 'planning',
  steps: [
    step('application', 1, 'Application', 'approved'),
    step('agreement', 2, 'Agreement', 'not-available'),
    step('disclosure', 3, 'Disclosure checklist', 'approved'),
    step('closing', 4, 'Closing checklist', 'not-started'),
    step('subsidy-rate', 5, 'Subsidy rate', 'not-available', 'Save the closing checklist first.'),
    step('annual-review', 6, 'Annual review', 'not-available', 'Save the closing checklist first.'),
    step('suspension', 7, 'Suspension', 'not-available', 'Save the closing checklist first.'),
  ],
  rail: {
    child: {
      name: 'Avery Testcase',
      personNumber: PERSONS.child.personNumber,
      birthDate: PERSONS.child.birthDate,
      sex: PERSONS.child.sex,
      age: 2,
      turns18On: '2042-03-03',
    },
    planApprovedOn: '2026-08-01',
    withGuardianSince: '2026-02-01',
    monthsWithGuardian: 7,
    monthsRequired: 6,
    courtOrderOn: null,
    pending: [],
    activity: [
      {
        at: '2026-09-16T10:00:00Z',
        step: 'disclosure',
        event: 'Disclosure checklist approved',
        by: 'SYN Supervisor',
      },
      {
        at: '2026-08-21T10:00:00Z',
        step: 'application',
        event: 'Application approved',
        by: 'SYN Supervisor',
      },
    ],
  },
};

/** Increment 268: the mocked guardianship list (with its steps) and the steps API of a case. */
export const guardianshipRoutes = (caseId: string): Record<string, unknown> => ({
  [`/casework/cases/${caseId}/guardianships`]: [
    { ...GUARDIANSHIP_PLANNING, steps: GUARDIANSHIP_STEPS.steps },
  ],
  [`/casework/guardianships/${GUARDIANSHIP_PLANNING.id}/steps`]: { ...GUARDIANSHIP_STEPS, caseId },
});

/** Increment 280: the adoption planning page of ADOPTION_PLACED before the TPR recommendation. */
const stop = (key: string, order: number, label: string, done: boolean, waitingFor: string[] = []) => ({
  key,
  order,
  label,
  done,
  locked: waitingFor.length > 0,
  waitingFor,
});
export const ADOPTION_STEPPER = {
  id: ADOPTION_PLACED.id,
  version: 4,
  caseId: '0199c000-0000-7000-8000-0000000000s3',
  caseNumber: 'SVC-26-00003',
  childPersonId: PERSONS.child.id,
  status: 'placed',
  disclosureStatus: 'submitted',
  breakStatus: 'none',
  finalisedOn: null,
  canWork: true,
  stops: [
    stop('tpr-recommendation', 1, 'TPR recommendation', false),
    stop('legal-custody', 2, 'Legal custody', false, ['TPR recommendation']),
    stop('termination-of-parental-rights', 3, 'Termination of parental rights', false, [
      'TPR recommendation',
    ]),
    stop('adoption-planning', 4, 'Adoption planning', false, ['TPR recommendation']),
    stop('adoption-subsidy', 5, 'Adoption subsidy', false, ['Adoption planning']),
    stop('break-the-link', 6, 'Break the link', false, ['Adoption planning']),
  ],
  tprRecommendation: {
    saved: false,
    savedAt: null,
    savedByName: null,
    answers: null,
    items: [
      ['tpr-order', 'Court order of TPR for parents', false],
      ['tpr-petition', 'Petition for TPR sent to court', false],
      ['hearing', 'Court hearing occurs', true],
      ['primary-adoption', 'Primary permanency plan is adoption', true],
    ].map(([key, label, met]) => ({
      key,
      label,
      met,
      detail: met ? 'From the records' : 'Not yet',
      required: true,
      message: `Please update ${label}`,
    })),
  },
  unknownParentPersonId: null,
  parents: [{ personId: PERSONS.parent.id, name: 'Jordan Testcase', unknown: false, rights: null }],
  legallyFree: false,
  legallyFreeOn: null,
  placement: { providerName: 'SYN Foster Home Birch', preAdoptive: false, startOn: '2026-03-01', months: 8 },
  pendingApprovals: [
    { kind: 'casework.adoption-disclosure', label: 'Adoption disclosure', stop: 'adoption-planning' },
  ],
  extraSteps: [
    { key: 'step-diligent-search', label: 'Diligent relative search', on: true },
    { key: 'step-icpc', label: 'ICPC approval of an interstate adoptive placement', on: false },
  ],
};

/** The same adoption after the recommendation: every stop to Adoption planning open. */
export const ADOPTION_STEPPER_RECOMMENDED = {
  ...ADOPTION_STEPPER,
  stops: ADOPTION_STEPPER.stops.map((s) =>
    s.key === 'tpr-recommendation'
      ? { ...s, done: true }
      : s.waitingFor.includes('TPR recommendation')
        ? { ...s, locked: false, waitingFor: [] }
        : s,
  ),
  tprRecommendation: {
    ...ADOPTION_STEPPER.tprRecommendation,
    saved: true,
    savedAt: '2026-11-05T15:00:00Z',
    savedByName: 'SYN Worker Lee',
    answers: { inCare15of22: false, parentUnknown: true, recommendationReason: 'neglect' },
    items: ADOPTION_STEPPER.tprRecommendation.items.map((i) => ({
      ...i,
      met: true,
      detail: 'From the records',
    })),
  },
};
