import { PERSONS } from './fixtures-cps-ir';
import { INTAKE_SUMMARY } from './fixtures-summary';
import { DRAFT_AGREEMENT } from './fixtures-agreement';

/** A service case from a request for services (increment 7), synthetic. */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

const stages = [
  { key: 'to-be-assigned', label: 'To be assigned', terminal: false },
  { key: 'open', label: 'Open', terminal: false },
  { key: 'closure-requested', label: 'Open', terminal: false },
  { key: 'closed', label: 'Closed', terminal: false },
  { key: 'cancelled', label: 'Cancelled (intake overridden)', terminal: true },
];

export const SERVICE_CASE_OPEN = {
  id: '0199c000-0000-7000-8000-0000000000s1',
  intakeSummary: { ...INTAKE_SUMMARY, dangerToWorker: false },
  version: 6,
  caseNumber: 'SVC-26-00001',
  caseLabel: 'In-home services case',
  status: 'open',
  statusLabel: 'Open',
  stages,
  programArea: 'in-home-services',
  subProgramArea: 'family-preservation',
  openedAt: iso(-10),
  serviceStartOn: iso(-9).slice(0, 10),
  closedAt: null,
  county: 'SYN Lake County',
  countySource: 'children',
  reopenCount: 0,
  reportId: null,
  worker: { id: 'syn-user-0001', name: 'SYN Admin One' },
  supervisor: { id: 'syn-user-0002', name: 'SYN Case Supervisor' },
  members: [
    { personId: PERSONS.child.id, roles: ['child'], person: PERSONS.child },
    { personId: PERSONS.parent.id, roles: ['parent'], person: PERSONS.parent, confirmedAt: iso(-2) },
  ],
  // Increment 93 (CJAMS): a draft agreement and a service with no actual dates yet.
  agreement: DRAFT_AGREEMENT,
  // Increment 156 (CJAMS agreements grid).
  agreements: [DRAFT_AGREEMENT],
  serviceLogs: [
    {
      id: '0199c000-0000-7000-8000-0000000000l1',
      service: 'SYN parenting group',
      provider: 'SYN Family Centre',
      personIds: [PERSONS.parent.id],
      plannedStart: iso(-3).slice(0, 10),
      plannedEnd: null,
      actualStart: null,
      actualEnd: null,
    },
  ],
  closureDecision: null,
  // Increment 125 (CJAMS Decision history and Relationship tab).
  decisions: [
    {
      id: '0199c000-0000-7000-8000-0000000000d1',
      kind: 'casework.assessment',
      title: 'Family Risk Assessment · SVC-26-00001',
      recordId: '0199c000-0000-7000-8000-000000000001',
      submittedAt: iso(-2),
      submittedByName: 'SYN Case Worker',
      assignedToName: 'SYN Supervisor',
      status: 'returned',
      decidedAt: iso(-1),
      decidedByName: 'SYN Supervisor',
      note: 'SYN: record who was present.',
    },
  ],
  relationships: [
    {
      personAId: PERSONS.parent.id,
      personBId: PERSONS.child.id,
      type: 'biological-parent',
      aToB: 'Biological parent',
      bToA: 'Biological child',
      isCaregiver: true,
    },
  ],
  assessments: {
    templates: [{ template: 'mfira', form: 'cps-ir.mfira', perChild: false, dueDays: 60 }],
    items: [
      {
        id: '0199c000-0000-7000-8000-0000000000x1',
        template: 'mfira',
        childPersonId: null,
        result: 'moderate',
        status: 'submitted',
        dueOn: null,
        submittedAt: iso(-2),
        decisionNote: null,
        formKey: 'cps-ir.mfira',
        answers: {},
      },
      // Increment 124: a returned SAFE-C the worker changes and sends again.
      {
        id: '0199c000-0000-7000-8000-0000000000x2',
        template: 'safe-c',
        childPersonId: PERSONS.child.id,
        result: 'safe',
        status: 'returned',
        dueOn: iso(3).slice(0, 10),
        submittedAt: iso(-3),
        decisionNote: 'SYN: record who was present.',
        formKey: 'cps-ir.safe-c',
        answers: {},
      },
    ],
    due: [{ template: 'safe-c', childPersonId: PERSONS.child.id, dueOn: iso(3).slice(0, 10) }],
  },
  visitationPlans: [
    {
      id: '0199c000-0000-7000-8000-0000000000v1',
      childPersonId: PERSONS.child.id,
      visitor: 'SYN Parent',
      frequency: 'weekly',
      location: 'SYN family centre',
      supervised: true,
      establishedOn: iso(-5).slice(0, 10),
      endOn: null,
      details: null,
    },
  ],
  // Increment 151: the in-home tab set, with the Plan of Safe Care (CJAMS POSC).
  tabs: [
    'relationships',
    'contacts',
    'plan',
    'safe-care',
    'agreement',
    'services',
    'assessments',
    'purchases',
    'removal',
    'permanency',
    'adoption',
    'guardianship',
    'expenses',
    'court',
    'icwa',
    'icpc',
    'credit',
    'signatures',
    'closure',
  ],
  plan: {
    id: '0199c000-0000-7000-8000-0000000000p1',
    version: 3,
    versionNo: 1,
    status: 'draft',
    decisionNote: null,
    decidedBy: null,
    // Increment 151 (CJAMS Add Service Plan): name, period, persons benefiting, created.
    name: 'SYN Family Service Plan',
    startOn: iso(-5).slice(0, 10),
    endOn: iso(175).slice(0, 10),
    beneficiaryPersonIds: [PERSONS.parent.id],
    createdAt: iso(-5),
    supervisorMaySign: false,
    candidacies: [] as unknown[],
    // Increment 95 (CJAMS): one refusal recorded on the version.
    signatures: [
      {
        id: '0199c000-0000-7000-8000-0000000000g1',
        signerType: 'parent',
        personId: PERSONS.parent.id,
        name: 'SYN Parent',
        signedOn: iso(-1).slice(0, 10),
        method: 'refused',
        drawn: false,
        uploadedReference: null,
        comments: null,
      },
    ],
    items: [
      {
        id: 'g1',
        parentId: null,
        kind: 'goal',
        code: 'safely-at-home',
        status: 'in-progress',
        text: 'Youth are safely maintained in their homes whenever possible and appropriate',
        responsible: null,
        beneficiaryPersonIds: [],
      },
      {
        id: 'o1',
        parentId: 'g1',
        kind: 'objective',
        text: 'SYN: calmer evenings at home',
        responsible: null,
        beneficiaryPersonIds: [],
      },
      {
        id: 'a1',
        parentId: 'o1',
        kind: 'action',
        text: 'SYN: attend a weekly parenting group',
        responsible: 'Parent',
        beneficiaryPersonIds: [PERSONS.parent.id],
        responsiblePersonId: PERSONS.parent.id,
        startOn: iso(-5).slice(0, 10),
        endOn: iso(85).slice(0, 10),
      },
    ],
    candidacy: null,
    checks: [
      {
        key: 'has-goal-objective-action',
        label: 'At least one goal with an objective and an action',
        met: true,
        detail: '1 of 1 goals complete',
      },
      {
        key: 'children-candidacy-recorded',
        label: 'Candidacy determination for every child on the case',
        met: false,
        detail: '0 of 1 children',
      },
    ],
  },
  planVersions: [
    {
      id: '0199c000-0000-7000-8000-0000000000p1',
      versionNo: 1,
      status: 'draft',
      submittedAt: null,
      decidedAt: null,
      name: 'SYN Family Service Plan',
      startOn: iso(-5).slice(0, 10),
      endOn: iso(175).slice(0, 10),
      submittedBy: null,
      decidedBy: null,
      createdAt: iso(-5),
      beneficiaryPersonIds: [PERSONS.parent.id],
      signatures: [
        {
          id: 'sg1',
          name: 'SYN Parent',
          signerType: 'parent',
          method: 'refused',
          signedOn: iso(-1).slice(0, 10),
        },
      ],
    },
  ],
  forms: { candidacy: 'casework.candidacy', closure: 'casework.closure' },
  closure: null,
  removals: [] as unknown[],
  closureChecks: [
    {
      key: 'plan-approved',
      label: 'An approved service plan',
      met: false,
      detail: 'No approved version yet',
    },
    {
      key: 'no-plan-pending',
      label: 'No service plan version waiting for the supervisor',
      met: true,
      detail: 'None waiting',
    },
    { key: 'closure-recorded', label: 'Closure record completed', met: false, detail: 'Missing' },
    {
      key: 'persons-confirmed',
      label: 'Everyone on the case is confirmed',
      met: false,
      detail: '1 of 2 confirmed',
    },
    {
      key: 'service-logs-complete',
      label: 'Every service log has its actual start and end',
      met: false,
      detail: '1 of 1 without actual dates',
    },
  ],
  timers: [
    {
      key: 'cihs-duration',
      label: 'In-home services period ends · SVC-26-00001',
      dueAt: iso(172),
      status: 'open',
      overdue: false,
    },
  ],
  availableActions: ['assign', 'request-closure'],
  isFamilyWorker: true,
  // Increment 151: one saved candidacy determination, for the candidacy History.
  history: [
    {
      at: iso(-4),
      action: 'casework.plan-candidacy-saved',
      actorName: 'SYN Admin One',
      detail: {
        childPersonId: PERSONS.child.id,
        track: 'traditional',
        candidate: true,
        determinedOn: iso(-5).slice(0, 10),
        criteria: ['prior-child-welfare'],
        ebpReferral: true,
      },
    },
  ],
  links: { report: null },
};

export const SERVICE_CASE_NEW = {
  ...SERVICE_CASE_OPEN,
  id: '0199c000-0000-7000-8000-0000000000s2',
  caseNumber: 'SVC-26-00002',
  status: 'to-be-assigned',
  statusLabel: 'To be assigned',
  serviceStartOn: null,
  worker: null,
  plan: null,
  planVersions: [],
  closureChecks: [],
  removals: [],
  timers: [],
  availableActions: ['assign'],
  isFamilyWorker: false,
};

export const SERVICE_CASE_ROWS = [SERVICE_CASE_NEW, SERVICE_CASE_OPEN].map((c) => ({
  id: c.id,
  caseNumber: c.caseNumber,
  status: c.status,
  programArea: c.programArea,
  worker: c.worker?.name ?? '',
  supervisor: c.supervisor.name,
  openedAt: c.openedAt,
  focus: 'Avery T.',
  nextDue: c.timers[0] ? { label: c.timers[0].label, dueAt: c.timers[0].dueAt } : null,
}));

export const CANDIDACY_FORM = {
  definition: {
    key: 'casework.candidacy',
    version: 1,
    sections: [
      {
        key: 'candidacy',
        label: 'Candidacy determination',
        fields: [
          { key: 'candidate', label: 'The child is a candidate for foster care', type: 'checkbox' },
          { key: 'rationale', label: 'Why', type: 'textarea', required: true },
        ],
      },
    ],
  },
  version: 1,
};

export const CLOSURE_FORM = {
  definition: {
    key: 'casework.closure',
    version: 1,
    sections: [
      {
        key: 'closure',
        label: 'Closing the case',
        fields: [{ key: 'summary', label: 'What changed for the family', type: 'textarea', required: true }],
      },
    ],
  },
  version: 1,
};

/** Code values the service case page loads. */
export const CASEWORK_CODES: Record<string, { key: string; label: string }[]> = {
  'plan-signer-type': [
    { key: 'parent', label: 'Parent' },
    { key: 'worker', label: 'Caseworker' },
  ],
  'signature-method': [
    { key: 'drawn', label: 'Signed on the pad' },
    { key: 'refused', label: 'Refused to sign' },
  ],
  'visit-frequency': [{ key: 'weekly', label: 'Weekly' }],
  'closure-decision': [
    { key: 'close-case', label: 'Close the case' },
    { key: 'close-transfer', label: 'Close and transfer' },
    { key: 'close-family-moved', label: 'Close: the family moved' },
  ],
  'case-member-role': [
    { key: 'child', label: 'Child' },
    { key: 'parent', label: 'Parent' },
  ],
  'program-area': [{ key: 'in-home-services', label: 'In-home services' }],
  'sub-program-area': [
    { key: 'family-preservation', label: 'Family preservation services' },
    // Increment 143: the Add Program Assignment list (video 3 f0071).
    { key: 'consolidated-services', label: 'Consolidated services' },
    { key: 'kinship-navigator-services', label: 'Kinship navigator' },
  ],
};

/** Increment 143: Program Sub Area lists per Program Area (Kinship navigator greyed out). */
export const PROGRAM_ASSIGNMENT_SETTINGS = {
  subAreas: {
    'child-protection': { subAreas: ['cps-ir'], disabled: [] },
    'in-home-services': {
      subAreas: ['consolidated-services', 'family-preservation', 'kinship-navigator-services'],
      disabled: ['kinship-navigator-services'],
    },
  },
  collateralRoles: [],
};
