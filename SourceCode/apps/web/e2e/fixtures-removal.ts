import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { PERSONS } from './fixtures-cps-ir';

/** A child-protection case with a child in care (increment 8), synthetic. */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

export const PROVIDERS = [
  {
    id: '0199c000-0000-7000-8000-0000000000v1',
    externalId: 'SYN-PRV-001',
    name: 'SYN Kinship Home Aspen',
    type: 'kin-home',
    licenceStatus: 'provisional',
    capacity: 2,
    county: 'Demo County',
  },
  {
    id: '0199c000-0000-7000-8000-0000000000v2',
    externalId: 'SYN-PRV-002',
    name: 'SYN Foster Home Birch',
    type: 'foster-home',
    licenceStatus: 'licensed',
    capacity: 3,
    county: 'Demo County',
  },
];

export const SERVICE_CASE_IN_CARE = {
  ...SERVICE_CASE_OPEN,
  id: '0199c000-0000-7000-8000-0000000000s3',
  caseNumber: 'SVC-26-00003',
  caseLabel: 'Child protection case',
  programArea: 'child-protection',
  subProgramArea: 'ongoing-cps',
  icwa: true,
  // Increment 184 (CC-10): a connected CPS case's records, read through with labels.
  cpsRecords: {
    contacts: [
      {
        id: 'cc1',
        caseNumber: 'CPS-26-00001',
        type: 'home-visit',
        occurredAt: iso(-30),
        location: null,
        completed: true,
      },
    ],
    assessments: [
      {
        id: 'ca1',
        caseNumber: 'CPS-26-00001',
        type: 'safety',
        result: 'safe-with-plan',
        status: 'approved',
        submittedAt: iso(-29),
      },
    ],
  },
  members: SERVICE_CASE_OPEN.members.map((m) =>
    m.roles.includes('child') ? { ...m, missingIdentifiers: ['medicaid'] } : m,
  ),
  closureChecks: [
    ...SERVICE_CASE_OPEN.closureChecks,
    {
      key: 'no-child-in-care',
      label: 'No child in out-of-home care (or waiting for removal approval)',
      met: false,
      detail: '1 removal(s) not ended',
    },
  ],
  removals: [
    {
      id: '0199c000-0000-7000-8000-0000000000e1',
      version: 3,
      episodeNo: 1,
      status: 'in-care',
      statusLabel: 'In care',
      child: PERSONS.child,
      childPersonId: PERSONS.child.id,
      removedAt: iso(-5),
      manner: 'court-ordered',
      reasons: ['neglect', 'inadequate-housing'],
      caretakerStructure: 'single-female',
      legalCustody: 'agency',
      circumstances: 'SYN: removed after the child was found alone at home.',
      courtShelter: { orderedOn: '2026-09-02', contraryToWelfare: true, reasonableEfforts: true },
      tprTimeline: {
        monthsInCare: 15.4,
        thresholdMonths: 15,
        windowMonths: 22,
        reached: true,
        date: '2026-09-20',
        petitionFiled: false,
      },
      shelterHearing: {
        on: iso(-4).slice(0, 10),
        contraryToWelfare: true,
        removalNecessary: true,
        reasonableEfforts: false,
      },
      decisionNote: 'Synthetic review note',
      decidedBy: 'SYN Case Supervisor',
      exit: null,
      noUnsafeReason: null,
      livingArrangements: [
        {
          id: 'la1',
          type: 'runaway',
          startAt: iso(-0.2),
          endAt: null,
          note: 'SYN: did not come home from school.',
          reportedAt: null,
          reportReference: null,
          status: 'submitted',
          statusLabel: 'Review',
          decisionNote: null,
        },
      ],
      checks: [
        { key: 'removal-recorded', label: 'Removal circumstances recorded', met: true, detail: 'Recorded' },
      ],
      placements: [
        {
          id: 'pl2',
          version: 2,
          status: 'approved',
          statusLabel: 'Approved',
          pendingAction: null,
          details: { structure: 'relative-foster-care', responseAccepted: 'yes' },
          provider: PROVIDERS[0],
          setting: 'foster-family-relative',
          startAt: iso(-2),
          endAt: null,
          endReason: null,
          justification: null,
          decisionNote: null,
        },
        {
          id: 'pl1',
          status: 'ended',
          statusLabel: 'Ended',
          provider: PROVIDERS[1],
          setting: 'foster-family-non-relative',
          startAt: iso(-5),
          endAt: iso(-2),
          endReason: 'moved',
          justification: 'SYN: no relative could be reached on the night of removal.',
          decisionNote: null,
        },
      ],
    },
  ],
};

export const REMOVAL_CODES: Record<string, { key: string; label: string }[]> = {
  'removal-manner': [
    { key: 'voluntary', label: 'Voluntary placement agreement' },
    { key: 'court-ordered', label: 'Court-ordered' },
  ],
  'removal-reason': [
    { key: 'neglect', label: 'Neglect' },
    { key: 'inadequate-housing', label: 'Inadequate housing' },
    { key: 'physical-abuse', label: 'Physical abuse' },
  ],
  'caretaker-structure': [
    { key: 'single-female', label: 'Single female' },
    { key: 'married-couple', label: 'Married couple' },
  ],
  'living-arrangement-type': [
    { key: 'runaway', label: 'Runaway or missing' },
    { key: 'fathers-home', label: "Father's Home" },
    { key: 'er-medical', label: 'ER Medical' },
  ],
  'legal-custody': [{ key: 'agency', label: 'Agency custody' }],
  'placement-setting': [
    { key: 'foster-family-relative', label: 'Foster family home, relative' },
    { key: 'foster-family-non-relative', label: 'Foster family home, non-relative' },
  ],
  'placement-end-reason': [{ key: 'moved', label: 'Child moved to another placement' }],
  // Increment 176: CJAMS lists (synthetic subsets).
  'placement-structure': [
    { key: 'regular-foster-care', label: 'Regular Foster Care' },
    { key: 'relative-foster-care', label: 'Relative Foster Care' },
  ],
  'placement-relationship': [
    { key: 'relative', label: 'Relative' },
    { key: 'non-relative', label: 'Non-Relative' },
  ],
  'placement-decline-reason': [{ key: 'no-capacity', label: 'No space available' }],
  // Increment 266: the three exit types and the reasons the videos show (generic wording).
  'placement-exit-type': [
    { key: 'change-of-placement', label: 'Change of Placement' },
    { key: 'change-of-structure', label: 'Change of placement structure only' },
    { key: 'permanently-leaving', label: 'Permanently Leaving Custody & Care' },
  ],
  'placement-exit-reason': [
    { key: 'adoption-non-relative', label: 'Adoption – non-relative' },
    { key: 'reunification', label: 'Reunify with parent or legal guardian' },
    { key: 'custody-guardianship-relative', label: 'Guardianship – relative' },
    { key: 'child-needs', label: "Move to meet the child's needs" },
  ],
  'placement-reminder': [{ key: 'court-order', label: 'Court order upload' }],
  'placement-on-entry': [{ key: 'foster-home', label: 'Foster home' }],
  'removal-factor': [{ key: 'imminent-risk', label: 'Imminent risk of harm' }],
  'reasonable-efforts': [{ key: 'child-oriented-activity', label: 'Child Oriented Activity' }],
  'afcars-condition': [
    { key: 'adhd', label: 'Attention deficit hyperactivity disorder' },
    { key: 'autism', label: 'Autism spectrum disorder' },
  ],
  'hospitalization-reason': [{ key: 'allergic-reaction', label: 'Allergic Reaction' }],
  // Increment 184: the derived type of hospitalization and the disability Yes detail lists.
  'hospitalization-type': [{ key: 'medical', label: 'Medical' }],
  'disability-hygiene': [{ key: 'independent', label: 'Independent' }],
  'disability-special-needs': [{ key: 'medical', label: 'Medical' }],
  'overstay-reason': [
    { key: 'unable-to-return', label: 'Unable to return to previous caregiver or placement provider' },
  ],
  'living-arrangement-relationship': [{ key: 'grandparent', label: 'Grandparent' }],
  'discharge-reason': [{ key: 'reunification', label: 'Reunified with parents or primary caretakers' }],
  'provider-type': [
    { key: 'kin-home', label: 'Kinship home' },
    { key: 'foster-home', label: 'Foster home' },
  ],
  'licence-status': [
    { key: 'licensed', label: 'Licensed' },
    { key: 'provisional', label: 'Provisional (kin, pending licensure)' },
  ],
  // Increment 242 (B4): the reason for not making efforts, the diagnosed answers and the form text.
  'no-efforts-reason': [{ key: 'imminent-danger', label: 'Imminent danger exists' }],
  'disability-diagnosed': [
    { key: 'select-disability', label: 'Select Disability' },
    { key: 'none-apply', label: 'Exam or assessment conducted and none of the conditions apply' },
  ],
  'removal-form-text': [
    {
      key: 'circumstances-instruction',
      label:
        'Please review the following list of Circumstances at Removal and select ALL that apply to this child.',
    },
    { key: 'disability-instruction', label: 'Please answer all the questions below.' },
    {
      key: 'disability-reset-confirm',
      label:
        "This action will reset all individual disabilities marked as 'Yes/Unknown' to 'No', Are you sure you want to proceed?",
    },
    { key: 'disabilities-saved', label: 'Disabilities Saved successfully' },
    { key: 'required-field', label: 'Please fill required field' },
    { key: 'sent', label: 'Child Removal Information sent to supervisor for approval' },
    { key: 'approved', label: 'Child removal approved successfully' },
  ],
  'shelter-completed-by': [
    { key: 'manual', label: 'Uploaded Manually' },
    { key: 'system', label: 'Uploaded via System' },
  ],
};

/** An approved permanency plan for the child in care (increment 12), synthetic. */
export const PERMANENCY_PLAN = {
  id: 'pp1',
  childPersonId: PERSONS.child.id,
  childName: 'Avery Testcase',
  versionNo: 1,
  status: 'approved',
  courtGoal: { goal: 'adoption', orderedOn: '2026-09-28' },
  primaryGoal: 'reunification',
  concurrentGoal: 'adoption',
  goalSetOn: iso(-4).slice(0, 10),
  // Increment 184 (ADP-1): the concurrent established date and the goal comments on the card.
  concurrentSetOn: iso(-4).slice(0, 10),
  primaryComments: 'SYN primary goal comment',
  concurrentComments: 'SYN concurrent goal comment',
  targetOn: null,
  justification: null,
  decisionNote: 'Synthetic review note',
  lastReviewedOn: null,
  endedOn: null,
  endReason: null,
  checks: [],
  reviews: [],
};
