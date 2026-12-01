/** QA case review (increments 52, 163): a cycle in review with one of three reviews approved. */
const REVIEW_ID = '0199c000-0000-7000-8000-0000000052r2';

export const QA_CYCLE = {
  id: '0199c000-0000-7000-8000-0000000052q1',
  name: 'SYN Q4 in-home review',
  status: 'sampled',
  sampleSize: 3,
  poolSize: 5,
  seed: 482915,
  sampledAt: '2026-10-09T15:00:00.000Z',
  closeNote: null,
  periodFrom: '2026-04-01',
  periodTo: '2026-09-30',
  instrument: { key: 'reporting.qa-instrument-cfsr', version: 1 },
  criteria: { caseTypes: ['in-home'], status: 'open' },
  createdAt: '2026-10-09T14:00:00.000Z',
  reviews: [
    {
      id: '0199c000-0000-7000-8000-0000000052r1',
      version: 4,
      caseId: '0199c000-0000-7000-8000-000000005201',
      caseNumber: 'SVC-26-00101',
      status: 'approved',
      reviewerId: 'syn-user-0002',
      reviewerName: 'SYN QA Reviewer',
      assignedAt: '2026-10-09T16:00:00.000Z',
      submittedAt: '2026-10-10T14:00:00.000Z',
      completedAt: '2026-10-10T15:00:00.000Z',
      outcome: 'partially-meets',
      outcomeRatings: {
        'safety-2': { rating: 'partially-achieved', applicable: 2, strengths: 1, needsImprovement: 1 },
      },
    },
    {
      id: REVIEW_ID,
      version: 1,
      caseId: '0199c000-0000-7000-8000-000000005203',
      caseNumber: 'SVC-26-00103',
      status: 'assigned',
      reviewerId: 'syn-user-0001',
      reviewerName: 'SYN Admin One',
      assignedAt: '2026-10-09T16:00:00.000Z',
      submittedAt: null,
      completedAt: null,
      outcome: null,
      outcomeRatings: null,
    },
    {
      id: '0199c000-0000-7000-8000-0000000052r3',
      version: 0,
      caseId: '0199c000-0000-7000-8000-000000005204',
      caseNumber: 'SVC-26-00104',
      status: 'pending',
      reviewerId: null,
      reviewerName: null,
      assignedAt: null,
      submittedAt: null,
      completedAt: null,
      outcome: null,
      outcomeRatings: null,
    },
  ],
};

export const QA_CYCLES = [{ ...QA_CYCLE, reviewCount: 3, completedCount: 1 }];

export const QA_MINE = [
  {
    id: REVIEW_ID,
    cycleId: QA_CYCLE.id,
    cycleName: QA_CYCLE.name,
    cycleStatus: 'sampled',
    caseId: '0199c000-0000-7000-8000-000000005203',
    caseNumber: 'SVC-26-00103',
    status: 'assigned',
    assignedAt: '2026-10-09T16:00:00.000Z',
    submittedAt: null,
    decisionNote: null,
  },
];

export const QA_REVIEWERS = [
  { id: 'syn-user-0001', name: 'SYN Admin One' },
  { id: 'syn-user-0002', name: 'SYN QA Reviewer' },
];

/** A short instrument: one outcome with an item that applies and one that does not. */
const FORM = {
  key: 'reporting.qa-instrument-cfsr',
  version: 1,
  sections: [
    {
      key: 'permanency-1',
      label: 'Permanency outcome 1: children have stable, permanent homes',
      fields: [
        {
          key: 'item-4',
          label: "Item 4. The placement was stable, and any move served the child's needs",
          type: 'guidance',
          text: 'Not applicable. Applies only to a child in foster care during the period.',
        },
        {
          key: 'item-5',
          label: 'Item 5. An appropriate permanency goal was set in time',
          type: 'radio',
          required: true,
          codeTable: 'qa-rating',
        },
        {
          key: 'item-5-rationale',
          label: 'Why item 5 needs improvement',
          type: 'textarea',
          required: true,
          visibleWhen: { field: 'item-5', equals: 'needs-improvement' },
        },
      ],
    },
    {
      key: 'summary',
      label: 'Findings',
      fields: [{ key: 'findings', label: 'Summary of findings', type: 'textarea', required: true }],
    },
  ],
};

const ITEMS = [
  {
    key: 'item-4',
    label: FORM.sections[0]!.fields[0]!.label,
    outcome: 'permanency-1',
    outcomeLabel: FORM.sections[0]!.label,
    applicable: false,
    reason: 'Applies only to a child in foster care during the period.',
  },
  {
    key: 'item-5',
    label: FORM.sections[0]!.fields[1]!.label,
    outcome: 'permanency-1',
    outcomeLabel: FORM.sections[0]!.label,
    applicable: true,
    reason: '',
  },
];

/** The reviewer's assigned review, a draft with one answer. */
export const QA_REVIEW = {
  id: REVIEW_ID,
  version: 1,
  cycleId: QA_CYCLE.id,
  cycleName: QA_CYCLE.name,
  cycleStatus: 'sampled',
  periodFrom: '2026-04-01',
  periodTo: '2026-09-30',
  caseId: '0199c000-0000-7000-8000-000000005203',
  caseNumber: 'SVC-26-00103',
  status: 'assigned',
  reviewerName: 'SYN Admin One',
  decidedByName: null,
  decidedAt: null,
  decisionNote: null,
  submittedAt: null,
  outcome: null,
  answers: { 'item-5': 'needs-improvement' },
  itemRatings: null,
  outcomeRatings: null,
  instrument: { key: FORM.key, version: 1, form: FORM },
  items: ITEMS,
  outcomes: [{ key: 'permanency-1', label: FORM.sections[0]!.label }],
  canEdit: true,
  canDecide: false,
};

/** The approved review as the QA supervisor sees one submitted by another reviewer. */
export const QA_REVIEW_SUBMITTED = {
  ...QA_REVIEW,
  id: '0199c000-0000-7000-8000-0000000052r1',
  caseNumber: 'SVC-26-00101',
  status: 'submitted',
  reviewerName: 'SYN QA Reviewer',
  outcome: 'partially-meets',
  answers: {
    'item-5': 'needs-improvement',
    'item-5-rationale': 'SYN: goal set late.',
    findings: 'SYN: goal late.',
  },
  itemRatings: { 'item-4': { rating: 'not-applicable' }, 'item-5': { rating: 'needs-improvement' } },
  outcomeRatings: {
    'permanency-1': { rating: 'not-achieved', applicable: 1, strengths: 0, needsImprovement: 1 },
  },
  canEdit: false,
  canDecide: true,
};

export const QA_RESULTS = {
  reviewCount: 3,
  approvedCount: 1,
  statuses: { approved: 1, assigned: 1, pending: 1 },
  items: ITEMS.map((i) => ({
    key: i.key,
    label: i.label,
    outcome: i.outcome,
    strength: 0,
    needsImprovement: i.applicable ? 1 : 0,
    notApplicable: i.applicable ? 0 : 1,
  })),
  outcomes: [{ key: 'permanency-1', label: FORM.sections[0]!.label, ratings: { 'not-achieved': 1 } }],
};

/** The finished review the case's worker and supervisor see on the History tab. */
export const QA_CASE_REVIEWS = {
  shared: true,
  reviews: [
    {
      id: '0199c000-0000-7000-8000-0000000052r1',
      cycleName: QA_CYCLE.name,
      periodFrom: '2026-04-01',
      periodTo: '2026-09-30',
      reviewerName: 'SYN QA Reviewer',
      approvedAt: '2026-10-10T15:00:00.000Z',
      outcome: 'partially-meets',
      outcomes: [{ key: 'permanency-1', label: FORM.sections[0]!.label, rating: 'not-achieved' }],
      items: [
        {
          key: 'item-4',
          label: ITEMS[0]!.label,
          outcome: 'permanency-1',
          rating: 'not-applicable',
          rationale: null,
        },
        {
          key: 'item-5',
          label: ITEMS[1]!.label,
          outcome: 'permanency-1',
          rating: 'needs-improvement',
          rationale: 'SYN: the goal was set four months late.',
        },
      ],
      findings: {
        findings: 'SYN: permanency planning started late.',
        correctiveAction: 'SYN: set goals at the first team meeting.',
        correctiveActionDue: '2026-12-31',
      },
    },
  ],
};

export const QA_CODES: Record<string, { key: string; label: string }[]> = {
  'qa-rating': [
    { key: 'strength', label: 'Strength' },
    { key: 'needs-improvement', label: 'Area needing improvement' },
    { key: 'not-applicable', label: 'Not applicable' },
  ],
  'qa-outcome': [
    { key: 'meets', label: 'Meets practice standards' },
    { key: 'partially-meets', label: 'Partially meets practice standards' },
    { key: 'does-not-meet', label: 'Does not meet practice standards' },
  ],
  'qa-outcome-rating': [
    { key: 'substantially-achieved', label: 'Substantially achieved' },
    { key: 'partially-achieved', label: 'Partially achieved' },
    { key: 'not-achieved', label: 'Not achieved' },
    { key: 'not-applicable', label: 'Not applicable' },
  ],
};
