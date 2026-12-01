import type { Page } from '@playwright/test';
import { APPROVALS, CASE, REPORT_PENDING } from './fixtures-cps-ir';
import { SERVICE_CASE_ROWS } from './fixtures-casework';
import { IVE_ROW } from './fixtures-ive';
import { PAYMENT_RUN, VALIDATIONS } from './fixtures-finance';
import { QA_MINE } from './fixtures-qa';
import { ICPC_ADMIN_LIST } from './fixtures-icpc';
import { mockApi, SESSION } from './mock-api';
import { USEFUL_LINKS } from './fixtures-intake-224';

/**
 * Increment 252 (look rollout, home dashboards): one synthetic user per role and the lists each
 * role's Workspace reads, with the clock fixed at 2026-11-05 15:00 UTC so day counts are stable.
 * Permissions follow the product role grants (packages/model/src/defaults/role-grants.ts), trimmed
 * to what the Workspace checks. Synthetic data only.
 */
export const FIXED_NOW = Date.parse('2026-11-05T15:00:00.000Z');
const at = (hours: number) => new Date(FIXED_NOW + hours * 3_600_000).toISOString();

const BASE = {
  'platform.session.read': 'read',
  'workflow.queue.read': 'read',
  'config.code-table.read': 'read',
};
const DECIDE = { 'workflow.approval.decide': 'use' };
const WORKLOAD = { 'workflow.workload.read': 'read' };
const CASEWORK = {
  'person.person.read': 'read',
  'intake.report.read': 'read',
  'investigation.case.read': 'read',
  'casework.case.read': 'read',
};

export const ROLE_PERMISSIONS: Record<string, Record<string, string>> = {
  caseworker: { ...BASE, ...CASEWORK, 'investigation.case.use': 'use', 'casework.case.use': 'use' },
  service: { ...BASE, 'casework.case.read': 'read', 'casework.case.use': 'use' },
  supervisor: {
    ...BASE,
    ...CASEWORK,
    ...DECIDE,
    ...WORKLOAD,
    'intake.report.use': 'use',
    'intake.report.decide': 'use',
    'investigation.case.use': 'use',
    'casework.case.assign': 'use',
  },
  director: { ...BASE, ...CASEWORK, ...DECIDE, ...WORKLOAD, 'reporting.qa-review.read': 'read' },
  ivespec: { ...BASE, 'eligibility.ive.read': 'read', 'eligibility.ive.use': 'use' },
  ivesup: { ...BASE, ...DECIDE, 'eligibility.ive.read': 'read', 'eligibility.ive.assign': 'use' },
  finworker: { ...BASE, ...DECIDE, 'finance.payment.read': 'read', 'finance.validation.read': 'read' },
  fiscalsup: {
    ...BASE,
    ...DECIDE,
    'finance.payment.read': 'read',
    'finance.payment.approve': 'use',
    'finance.validation.read': 'read',
  },
  qa: {
    ...BASE,
    'reporting.qa-review.read': 'read',
    'reporting.qa-review.use': 'use',
    'casework.case.read': 'read',
  },
  state: { ...BASE, ...DECIDE, 'icpc.request.read': 'read', 'icpc.request.approve': 'use' },
  appeal: { ...BASE, ...CASEWORK, 'appeal.case.use': 'use' },
  admin: { ...BASE, 'config.change-package.read': 'use', 'platform.org-unit.manage': 'use' },
};

export const ROLE_NAMES: Record<string, string> = {
  caseworker: 'SYN Case Worker',
  service: 'SYN Service Worker',
  supervisor: 'SYN Case Supervisor',
  director: 'SYN Director',
  ivespec: 'SYN Eligibility Specialist',
  ivesup: 'SYN Eligibility Supervisor',
  finworker: 'SYN Fiscal Worker',
  fiscalsup: 'SYN Fiscal Supervisor',
  qa: 'SYN Review Lead',
  state: 'SYN Compact Administrator',
  appeal: 'SYN Appeal Worker',
  admin: 'SYN Admin One',
};

const item = (id: string, group: string, hours: number, title: string, kind = 'timer') => ({
  id,
  group,
  kind,
  title,
  detail: group === 'done' ? 'Done' : '',
  dueAt: at(hours),
  link: `/app/investigation/cases/${CASE.id}`,
});
export const ROLE_QUEUE = {
  groups: {
    overdue: [
      item('h1', 'overdue', -50, 'Face-to-face contact · CPS-26-00101'),
      item('h2', 'overdue', -4, 'Safety assessment · CPS-26-00101'),
    ],
    today: [item('h3', 'today', 3, 'Contact note · CPS-26-00103')],
    new: [item('h4', 'new', 30, 'Case plan review · SVC-26-00011', 'approval')],
    upcoming: [
      item('h5', 'upcoming', 48, 'Risk assessment · CPS-26-00103'),
      item('h6', 'upcoming', 96, 'Monthly visit · SVC-26-00011'),
    ],
    done: [item('h7', 'done', -20, 'Initial contact · CPS-26-00099')],
  },
  counts: { overdue: 2, today: 1, awaitingApproval: 1, mySubmissionsPending: 1 },
};

const worker = (userId: string, displayName: string, status: string, overdue: number) => ({
  userId,
  displayName,
  roles: ['Case worker'],
  unit: 'SYN Team A',
  counts: {},
  bySubKind: {},
  openItems: 4,
  overdue,
  dueSoon: 1,
  pendingApprovals: 0,
  score: 4,
  standard: 3,
  percentOfStandard: status === 'over' ? 133 : 67,
  status,
  statusLabel: status === 'over' ? 'Over standard' : 'Within standard',
});
export const WORKERS = [
  worker('syn-user-0005', 'SYN Case Worker', 'over', 1),
  worker('syn-user-0007', 'SYN Second Case Worker', 'within', 0),
];

export const CPS_ROWS = [
  {
    id: CASE.id,
    caseNumber: 'CPS-26-00101',
    pathway: 'ir',
    caseLabel: 'Investigation',
    status: 'open',
    disposition: null,
    worker: 'SYN Case Worker',
    supervisor: 'SYN Case Supervisor',
    startedAt: at(-24 * 10),
    focus: 'Avery T.',
    nextDue: { label: 'Face-to-face contact', dueAt: at(-50) },
    purpose: 'cps',
    jurisdiction: 'SYN County',
  },
  {
    id: '0199c000-0000-7000-8000-000000252002',
    caseNumber: 'CPS-26-00103',
    pathway: 'ar',
    caseLabel: 'Family assessment',
    status: 'assigned',
    disposition: null,
    worker: 'SYN Case Worker',
    supervisor: 'SYN Case Supervisor',
    startedAt: at(-24 * 2),
    focus: 'Quinn B.',
    nextDue: null,
    purpose: 'cps',
    jurisdiction: 'SYN County',
  },
];
export const APPEAL_ROWS = [
  {
    ...CPS_ROWS[0],
    id: '0199c000-0000-7000-8000-000000252010',
    caseNumber: 'CPS-26-00201',
    status: 'appeal',
  },
  {
    ...CPS_ROWS[0],
    id: '0199c000-0000-7000-8000-000000252011',
    caseNumber: 'CPS-26-00202',
    status: 'appeal-decided',
  },
];
const IVE_ROWS = [
  { ...IVE_ROW, createdAt: at(-24 * 3) },
  {
    ...IVE_ROW,
    id: '0199c000-0000-7000-8000-000000252020',
    caseNumber: 'SVC-26-00012',
    status: 'returned',
    createdAt: at(-24),
  },
];
const RUNS = [
  { ...PAYMENT_RUN, createdAt: at(-24 * 2) },
  { ...PAYMENT_RUN, id: '0199c000-0000-7000-8000-000000252030', status: 'submitted', createdAt: at(-24) },
  { ...PAYMENT_RUN, id: '0199c000-0000-7000-8000-000000252031', status: 'returned', createdAt: at(-30) },
];
const VALIDATION_ROWS = [
  ...VALIDATIONS,
  {
    ...VALIDATIONS[0],
    id: 'syn-val-252',
    status: 'exception',
    exceptions: [{ rule: 'R1', message: 'SYN days over the month' }],
  },
];
const PENDING = [{ ...REPORT_PENDING, decisionDueAt: at(-1) }];

export function roleSession(role: string): Record<string, unknown> {
  return {
    ...SESSION,
    userId: `syn-user-252-${role}`,
    displayName: ROLE_NAMES[role],
    permissions: ROLE_PERMISSIONS[role],
  };
}

/** The role's mocks over the shared ones; `links` are the agency's Useful Links. */
export async function mockRole(
  page: Page,
  role: string,
  links: readonly unknown[] = USEFUL_LINKS,
): Promise<void> {
  await page.clock.setFixedTime(FIXED_NOW);
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const scope = url.searchParams.get('scope');
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === '/platform/session') return json(roleSession(role));
    if (path === '/work/queue') return json(ROLE_QUEUE);
    if (path === '/work/approvals') return json(APPROVALS);
    if (path === '/work/workload') return json({ unitId: null, units: [], dueSoonDays: 3, workers: WORKERS });
    if (path === '/work/ui-settings')
      return json({ sectionMenu: 'vertical', helpLinks: [], usefulLinks: links });
    if (path === '/investigation/cases') return json(scope === 'appeals' ? APPEAL_ROWS : CPS_ROWS);
    if (path === '/casework/cases') return json(SERVICE_CASE_ROWS);
    if (path === '/intake/reports' && scope === 'pending') return json(PENDING);
    if (path === '/eligibility/determinations')
      return json(
        scope === 'to-be-assigned' ? [{ ...IVE_ROW, status: 'to-be-assigned', specialist: null }] : IVE_ROWS,
      );
    if (path === '/finance/runs') return json(RUNS);
    if (path === '/finance/validations') return json(VALIDATION_ROWS);
    if (path === '/reporting/qa/reviews/mine')
      return json([...QA_MINE, { ...QA_MINE[0], id: 'syn-qa-252', status: 'returned' }]);
    if (path === '/icpc/requests') return json(ICPC_ADMIN_LIST);
    // The shared mock answers /investigation/expungement-review (one record due, one held).
    return route.fallback();
  });
}
