/** Synthetic CPS-IR fixtures for hermetic UI and accessibility tests. No real data. */
import { SDM_DRAFT, SDM_SUBMITTED } from './fixtures-sdm';
import { INTAKE_EXTRAS } from './fixtures-intake-extras';
import { INTAKE_SUMMARY } from './fixtures-summary';
import { CASE_ASSIGNMENTS, CASE_RECORDS, RELATED_CASES } from './fixtures-records';
export { APPROVAL_HISTORY } from './fixtures-intake-extras';

const now = Date.now();
const iso = (hours: number) => new Date(now + hours * 3_600_000).toISOString();

export const PERSONS = {
  child: {
    id: '0199c000-0000-7000-8000-00000000c001',
    personNumber: 'P-26-00001',
    givenName: 'Avery',
    familyName: 'Testcase',
    birthDate: '2024-03-03',
    sex: 'f',
    county: null,
  },
  parent: {
    id: '0199c000-0000-7000-8000-00000000c002',
    personNumber: 'P-26-00002',
    givenName: 'Jordan',
    familyName: 'Testcase',
    birthDate: '1994-07-21',
    sex: null,
    county: null,
  },
};

const history = [
  { at: iso(-30), action: 'report.created', actorName: 'SYN Intake Worker', detail: null },
  { at: iso(-29), action: 'report.submitted', actorName: 'SYN Intake Worker', detail: null },
  {
    at: iso(-28),
    action: 'report.screen-in',
    actorName: 'SYN Case Supervisor',
    detail: { note: 'Physical abuse, child under 3' },
  },
  {
    at: iso(-28),
    action: 'investigation.opened',
    actorName: 'SYN Case Supervisor',
    detail: { caseNumber: 'CPS-26-00001' },
  },
  { at: iso(-20), action: 'investigation.accepted', actorName: 'SYN Case Worker', detail: null },
  {
    at: iso(-6),
    action: 'investigation.contact-recorded',
    actorName: 'SYN Case Worker',
    detail: { type: 'home-visit' },
  },
];

export const REPORT_DRAFT = {
  id: '0199c000-0000-7000-8000-0000000000r1',
  version: 4,
  reportNumber: 'IR-26-00001',
  status: 'draft',
  statusLabel: 'Draft',
  ...INTAKE_EXTRAS,
  receivedAt: iso(-2),
  channel: 'phone',
  purpose: 'cps',
  // Increment 114: Jordan is Avery's parent and caregiver.
  relationships: [
    {
      id: '0199c000-0000-7000-8000-00000000rl01',
      personAId: PERSONS.parent.id,
      personBId: PERSONS.child.id,
      type: 'parent',
      aToB: 'Parent',
      bToA: 'Daughter',
      isCaregiver: true,
    },
  ],
  intake: {
    purposeLabel: 'Child protective services',
    opensCase: true,
    screens: true,
    caseKind: 'investigation',
  },
  details: null as null | { formKey: string; answers: Record<string, unknown> | null },
  submitChecks: [
    {
      key: 'has-victim-and-maltreator',
      label: 'At least one alleged victim and one alleged maltreator',
      met: true,
      detail: '1 alleged victim(s), 1 alleged maltreator(s)',
    },
    { key: 'has-allegation', label: 'At least one allegation', met: true, detail: '1 recorded' },
    { key: 'delay-reason-when-late', label: 'Reason for late submission', met: true, detail: 'Not needed' },
  ],
  reporterName: 'SYN School counsellor',
  reporterRelationship: 'school counsellor',
  reporterMandated: true,
  anonymous: false,
  incidentDate: '2026-10-06',
  incidentLocation: 'Home',
  county: 'SYN County',
  narrative: 'SYN narrative: bruising on the child’s arm.',
  immediateCriteria: [],
  childFatality: false,
  traffickingConcern: false,
  providerInvolved: false,
  screenerId: 'syn-user-intake',
  screener: 'SYN Intake Worker',
  submittedDelayReason: null,
  recommendedPathway: null,
  recommendedResponseHours: null,
  screeningRuleRef: null,
  decision: null,
  decisionReason: null,
  decidedByName: null,
  investigationId: null,
  participants: [
    {
      id: 'pa-1',
      personId: PERSONS.child.id,
      roles: ['alleged-victim'],
      relationshipToVictim: null,
      personRole: 'in-household',
      person: PERSONS.child,
    },
    {
      id: 'pa-2',
      personId: PERSONS.parent.id,
      roles: ['alleged-maltreator'],
      relationshipToVictim: 'parent',
      personRole: 'other',
      person: PERSONS.parent,
    },
  ],
  allegations: [
    {
      id: 'al-1',
      victimParticipantId: 'pa-1',
      maltreatorParticipantId: 'pa-2',
      type: 'physical-abuse',
      subtype: 'pa-suspicious-injury',
      incidentDate: '2026-10-06',
    },
  ],
  screening: {
    responseHours: 24,
    pathway: 'ir',
    pathwayLabel: 'Investigation',
    onlyRiskOfHarm: false,
    ruleRef: 'cps-ir.screening-response@v3#abuse',
    reasons: ['Abuse alleged'],
    recommendation: 'screen-in',
  },
  sdm: SDM_DRAFT,
  availableActions: ['submit'],
  timers: [{ key: 'intake-submission', label: 'Submit intake for screening · IR-26-00001', dueAt: iso(118) }],
  history: history.slice(0, 1),
};

export const REPORT_PENDING = {
  ...REPORT_DRAFT,
  id: '0199c000-0000-7000-8000-0000000000r2',
  status: 'pending-approval',
  statusLabel: 'Waiting for screening decision',
  recommendedPathway: 'ir',
  recommendedResponseHours: 24,
  screeningRuleRef: 'cps-ir.screening-response@v3#sdm-ar-24',
  recommendedDecision: 'screen-in',
  sdm: SDM_SUBMITTED,
  screening: null,
  availableActions: ['screen-in', 'screen-out', 'return'],
  timers: [],
  history: history.slice(0, 2),
};

export const CASE = {
  id: '0199c000-0000-7000-8000-0000000000c1',
  intakeSummary: INTAKE_SUMMARY,
  records: CASE_RECORDS,
  relatedCases: RELATED_CASES,
  version: 7,
  caseNumber: 'CPS-26-00001',
  caseLabel: 'Investigation',
  status: 'open',
  statusLabel: 'Investigation open',
  pathway: 'ir',
  sections: { findings: true, summary: false, appeal: true },
  summary: null as null | { formKey: string; label: string; answers: Record<string, unknown> | null },
  stages: [
    { key: 'assigned', label: 'Assigned, not yet accepted', terminal: false },
    { key: 'open', label: 'Investigation open', terminal: false },
    { key: 'completion-requested', label: 'Completion requested', terminal: false },
    { key: 'completed', label: 'Completed', terminal: false },
    { key: 'appeal', label: 'Under appeal', terminal: false },
    { key: 'appeal-decided', label: 'Appeal decided', terminal: false },
    { key: 'expunged', label: 'Expunged', terminal: true },
    { key: 'cancelled', label: 'Cancelled (intake overridden)', terminal: true },
  ],
  disposition: null,
  startedAt: iso(-28),
  completedAt: null,
  expungementEligibleOn: null as string | null,
  expungementAction: null as string | null,
  retention: {
    state: 'not-yet' as 'not-yet' | 'due' | 'held',
    eligibleOn: null as string | null,
    heldBy: null as null | { id: string; reportNumber: string },
  },
  worker: { id: 'syn-user-0001', name: 'SYN Case Worker' },
  supervisor: { id: 'syn-user-sup', name: 'SYN Case Supervisor' },
  appealWorker: null,
  report: {
    id: REPORT_PENDING.id,
    reportNumber: 'IR-26-00002',
    receivedAt: iso(-30),
    narrative: 'SYN narrative',
  },
  participants: [
    { personId: PERSONS.child.id, roles: ['alleged-victim'], person: PERSONS.child },
    { personId: PERSONS.parent.id, roles: ['alleged-maltreator'], person: PERSONS.parent },
  ],
  relationships: [{ id: 'rel-1', personAId: PERSONS.parent.id, personBId: PERSONS.child.id, type: 'parent' }],
  allegations: [
    {
      id: 'al-1',
      victimParticipantId: 'pa-1',
      maltreatorParticipantId: 'pa-2',
      type: 'physical-abuse',
      incidentDate: null,
      victimPersonId: PERSONS.child.id,
      maltreatorPersonId: PERSONS.parent.id,
      finding: null,
    },
  ],
  contacts: [
    {
      id: 'ct-1',
      type: 'home-visit',
      occurredAt: iso(-6),
      location: 'Home',
      participantPersonIds: [PERSONS.child.id],
      childSeenAlone: true,
      narrative: 'SYN home visit.',
      editable: true,
      addendumOf: null,
    },
  ],
  // Increment 91: the assessment catalogue (CJAMS templates).
  assessmentCatalogue: [
    {
      template: 'safe-c',
      form: 'cps-ir.safe-c',
      category: 'safety',
      dueDays: 10,
      dueOn: iso(240),
      perChild: true,
      result: 'safe-c',
    },
    {
      template: 'mfira',
      form: 'cps-ir.mfira',
      category: 'risk',
      dueDays: 60,
      dueOn: iso(1440),
      perChild: false,
      result: 'mfira',
    },
    {
      template: 'safety',
      form: 'cps-ir.safety-assessment',
      category: 'safety',
      dueDays: 10,
      dueOn: iso(240),
      perChild: true,
      result: '',
    },
    {
      template: 'risk',
      form: 'cps-ir.risk-assessment',
      category: 'risk',
      dueDays: 60,
      dueOn: iso(1440),
      perChild: false,
      result: '',
    },
  ],
  assessments: [
    {
      id: 'as-1',
      type: 'safety',
      childPersonId: PERSONS.child.id,
      result: 'safe-with-plan',
      status: 'submitted',
      createdAt: iso(-5),
      // Increment 117: the submitted answers the supervisor reads before approving.
      formKey: 'cps-ir.safety-assessment',
      answers: { decision: 'safe-with-plan' },
    },
  ],
  // Increment 120 (CJAMS ASSIGNMENTS).
  assignments: CASE_ASSIGNMENTS,
  requests: [],
  appeal: null,
  timers: [
    {
      key: 'case-closure',
      label: 'Complete the investigation · CPS-26-00001',
      dueAt: iso(1400),
      overdue: false,
    },
    {
      key: 'face-to-face',
      label: 'Face-to-face contact with alleged victim · CPS-26-00001',
      dueAt: iso(-2),
      overdue: true,
    },
  ],
  prerequisites: [
    {
      key: 'face-to-face-done',
      label: 'Face-to-face contact with every alleged victim',
      met: true,
      detail: '1 of 1 seen',
    },
    {
      key: 'findings-recorded',
      label: 'A finding for every allegation',
      met: false,
      detail: '0 of 1 recorded',
    },
  ],
  availableActions: ['request-completion'],
  history,
};

export const QUEUE = {
  groups: {
    overdue: [
      {
        id: 'q1',
        group: 'overdue',
        kind: 'timer',
        title: 'Face-to-face contact with alleged victim · CPS-26-00001',
        detail: '',
        dueAt: iso(-2),
        link: `/app/investigation/cases/${CASE.id}`,
      },
    ],
    today: [],
    new: [
      {
        id: 'q2',
        group: 'new',
        kind: 'approval',
        title: 'Safety assessment · CPS-26-00001',
        detail: 'Result: safe-with-plan',
        dueAt: iso(40),
        link: '/app/work/approvals',
      },
    ],
    upcoming: [
      {
        id: 'q3',
        group: 'upcoming',
        kind: 'timer',
        title: 'Complete the investigation · CPS-26-00001',
        detail: '',
        dueAt: iso(1400),
        link: `/app/investigation/cases/${CASE.id}`,
      },
    ],
    done: [],
  },
  counts: { overdue: 1, today: 0, awaitingApproval: 1, mySubmissionsPending: 0 },
};

export const APPROVALS = [
  {
    id: 'ap-1',
    version: 0,
    kind: 'investigation.assessment',
    title: 'Safety assessment · CPS-26-00001',
    summary: 'Result: safe-with-plan',
    submittedAt: iso(-5),
    dueAt: iso(40),
    ownSubmission: false,
    link: `/app/investigation/cases/${CASE.id}`,
    group: 'assessment',
    event: 'Assessment review',
    submittedByName: 'SYN Case Worker',
    assignedTo: 'syn-user-0001',
    assignedToMe: true,
    assignedToName: 'SYN Admin One',
  },
  {
    id: 'ap-2',
    version: 0,
    kind: 'intake.screening',
    title: 'Screening decision · IR-26-00002',
    summary: 'Recommended: investigation, 24 h response',
    submittedAt: iso(-3),
    dueAt: iso(-1),
    ownSubmission: false,
    link: `/app/intake/reports/${REPORT_PENDING.id}`,
    group: 'case',
    event: 'Screening decision',
    submittedByName: 'SYN Intake Worker',
    assignedTo: null,
    assignedToMe: false,
    assignedToName: null,
  },
];

export { CODES, SAFETY_FORM } from './fixtures-cps-ir-codes';
