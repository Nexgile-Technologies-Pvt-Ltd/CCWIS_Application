import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { PERSONS } from './fixtures-cps-ir';

/**
 * Increment 236 (out-of-home spec part B, B12): an open in-home case with two service plans — the
 * latest a draft ready to send, the other approved and ended (a closed plan to import from) — the
 * automatic age reason on the child, the versions grid's documents, and the supervisor's view of a
 * pending version. Synthetic data only.
 */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const day = (days: number) => iso(days).slice(0, 10);

const OPEN = SERVICE_CASE_OPEN;
const LATEST_ID = OPEN.plan.id;
export const EARLIER_ID = '0199c000-0000-7000-8000-0000000236e1';
export const EARLIER_SERIES = '0199c000-0000-7000-8000-0000000236s1';
const LATEST_SERIES = '0199c000-0000-7000-8000-0000000236s2';

const progress = (total: number, achieved: number, notAchieved: number) => ({
  total,
  achieved,
  notAchieved,
  inProgress: total - achieved - notAchieved,
  percent: total ? Math.round((achieved / total) * 100) : 0,
});

const versionOf = (v: (typeof OPEN.planVersions)[number], extra: Record<string, unknown>) => ({
  ...v,
  seriesId: LATEST_SERIES,
  restricted: false,
  documents: ['in-home', 'out-of-home'],
  approval: null,
  ...extra,
});

/** The worker's case: the draft plan with every check met. */
export const SERVICE_CASE_B12 = {
  ...OPEN,
  plan: {
    ...OPEN.plan,
    seriesId: LATEST_SERIES,
    restricted: false,
    progress: progress(1, 0, 0),
    ageReasons: { [PERSONS.child.id]: 'not-eligible-age' },
    reviewDueOn: null,
    items: OPEN.plan.items.map((i) => (i.kind === 'goal' ? i : { ...i, status: 'in-progress' })),
    checks: OPEN.plan.checks.map((c) => ({ ...c, met: true })),
  },
  planVersions: OPEN.planVersions.map((v) => versionOf(v, {})),
  servicePlans: [
    {
      seriesId: LATEST_SERIES,
      currentVersionId: LATEST_ID,
      versionNo: 2,
      status: 'draft',
      name: 'SYN Family Service Plan',
      startOn: day(-5),
      endOn: day(175),
      approvedOn: null,
      versions: 1,
      closed: false,
      progress: progress(1, 0, 0),
    },
    {
      seriesId: EARLIER_SERIES,
      currentVersionId: EARLIER_ID,
      versionNo: 1,
      status: 'approved',
      name: 'SYN Earlier Family Service Plan',
      startOn: day(-200),
      endOn: day(-20),
      approvedOn: iso(-190),
      versions: 1,
      closed: true,
      progress: progress(2, 1, 1),
    },
  ],
};

/** SELECT PLAN on the earlier plan: its block and versions (`GET casework/plans/:id/view`). */
export const EARLIER_PLAN_VIEW = {
  plan: {
    ...SERVICE_CASE_B12.plan,
    id: EARLIER_ID,
    versionNo: 1,
    status: 'approved',
    name: 'SYN Earlier Family Service Plan',
    startOn: day(-200),
    endOn: day(-20),
    approvedOn: iso(-190),
    seriesId: EARLIER_SERIES,
    progress: progress(2, 1, 1),
    reviewDueOn: day(-10),
    checks: [],
  },
  planVersions: [
    versionOf(OPEN.planVersions[0]!, {
      id: EARLIER_ID,
      status: 'approved',
      seriesId: EARLIER_SERIES,
      name: 'SYN Earlier Family Service Plan',
      submittedAt: iso(-195),
      decidedAt: iso(-190),
      submittedBy: 'SYN Admin One',
      decidedBy: 'SYN Supervisor Park',
      restricted: true,
    }),
  ],
};

/** The plan card's History. */
export const PLAN_HISTORY = [
  {
    at: iso(-2),
    action: 'casework.plan-item-added',
    label: 'Added: action',
    versionNo: 2,
    by: 'SYN Admin One',
    note: null,
  },
  {
    at: iso(-5),
    action: 'casework.plan-version-started',
    label: 'Version created',
    versionNo: 2,
    by: 'SYN Admin One',
    note: null,
  },
];

/** The supervisor's view: the version waits for them (✓ / ✕ on the row). */
export const SERVICE_CASE_B12_PENDING = {
  ...SERVICE_CASE_B12,
  isFamilyWorker: false,
  plan: { ...SERVICE_CASE_B12.plan, status: 'submitted', supervisorMaySign: true },
  planVersions: SERVICE_CASE_B12.planVersions.map((v) => ({
    ...v,
    status: 'submitted',
    submittedAt: iso(-1),
    submittedBy: 'SYN Admin One',
    approval: { id: '0199c000-0000-7000-8000-0000000236a1', version: 1 },
  })),
};

/** The code values the B12 screens show (the product defaults' words). */
export const B12_CODES: Record<string, { key: string; label: string }[]> = {
  'plan-item-status': [
    { key: 'in-progress', label: 'In Progress' },
    { key: 'achieved', label: 'Achieved' },
    { key: 'not-achieved', label: 'Not Achieved' },
  ],
  'candidacy-criterion': [
    { key: 'complex-medical', label: 'Complex Medical Needs' },
    { key: 'complex-behavioral', label: 'Complex Psychological or Behavioral Needs' },
    { key: 'djs-involvement', label: 'Juvenile services involvement' },
    { key: 'informal-kinship', label: 'Informal Kinship' },
    { key: 'prior-child-welfare', label: 'Prior Child Welfare Experience' },
    { key: 'none', label: 'None' },
  ],
  'ebp-reason': [
    { key: 'not-available', label: 'Not Available at the Local Agency' },
    { key: 'not-eligible-age', label: 'Youth Not Eligibility based on Age' },
  ],
  need: [
    { key: 'parenting', label: 'Parenting skills' },
    { key: 'housing', label: 'Housing' },
  ],
  strength: [
    { key: 'motivated', label: 'Motivated to make changes' },
    { key: 'bond', label: 'Strong bond between caregiver and child' },
  ],
};
