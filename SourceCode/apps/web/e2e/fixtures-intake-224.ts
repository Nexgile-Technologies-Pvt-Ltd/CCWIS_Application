import type { Page } from '@playwright/test';
import { CASE, REPORT_PENDING } from './fixtures-cps-ir';
import { mockApi, SESSION } from './mock-api';

/**
 * Increment 224 (intake redesign): an intake worker with twelve synthetic reports and a work queue
 * that points at them, for the Workspace, the report list and the report record. Synthetic only.
 */
const iso = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

export const INTAKE_WORKER = {
  ...SESSION,
  userId: 'syn-user-0002',
  displayName: 'SYN Intake Worker',
  permissions: {
    'platform.session.read': 'read',
    'workflow.queue.read': 'read',
    'intake.report.read': 'read',
    'intake.report.use': 'use',
    'person.person.read': 'read',
    'person.person.use': 'use',
    'search.global.read': 'read',
    'documents.document.upload': 'use',
  },
};

const ids = Array.from(
  { length: 12 },
  (_, i) => `0199c000-0000-7000-8000-0000002240${String(i).padStart(2, '0')}`,
);
const STATUSES = [
  'draft',
  'draft',
  'draft',
  'screened-in',
  'draft',
  'pending-approval',
  'returned',
  'screened-out',
  'draft',
  'screened-in',
  'draft',
  'draft',
];
export const INTAKE_ROWS = ids.map((id, i) => ({
  id,
  reportNumber: `IR-26-0${String(100 + i)}`,
  status: STATUSES[i] ?? 'draft',
  purpose: 'cps',
  receivedAt: iso(-24 * (i + 1)),
  updatedAt: iso(-12 * (i + 1)),
  submittedAt: STATUSES[i] === 'draft' ? null : iso(-20 * (i + 1)),
  decisionDueAt: STATUSES[i] === 'pending-approval' ? iso(5) : null,
  channel: 'phone',
  decision: STATUSES[i] === 'screened-in' ? 'screen-in' : null,
  recommendedResponseHours: STATUSES[i] === 'screened-in' ? (i === 3 ? 0 : 24) : null,
  screener: 'SYN Intake Worker',
  investigationId: STATUSES[i] === 'screened-in' ? CASE.id : null,
  headOfHousehold: i % 3 ? null : 'SYN Jordan Testparent',
  priorReports: i % 4 ? 0 : 1,
}));

const item = (i: number, group: string, hours: number) => ({
  id: `q${i}`,
  group,
  kind: 'timer',
  title: 'Submit intake for screening',
  detail: '',
  dueAt: iso(hours),
  link: `/app/intake/reports/${ids[i]}`,
});
export const INTAKE_QUEUE = {
  groups: {
    overdue: [item(0, 'overdue', -24 * 7), item(1, 'overdue', -24 * 5), item(2, 'overdue', -24 * 2)],
    today: [item(4, 'today', 3)],
    new: [],
    upcoming: [
      item(8, 'upcoming', 48),
      item(10, 'upcoming', 50),
      item(11, 'upcoming', 24 * 4),
      ...Array.from({ length: 5 }, (_, n) => ({ ...item(11, 'upcoming', 24 * 5 + n), id: `qx${n}` })),
    ],
    done: [{ ...item(3, 'done', -30), detail: 'Done' }],
  },
  counts: { overdue: 3, today: 1, awaitingApproval: 0, mySubmissionsPending: 1 },
};

/** A decided report (screened in, a case opened) for the record view. */
export const INTAKE_RECORD = {
  ...REPORT_PENDING,
  id: '0199c000-0000-7000-8000-000000224099',
  reportNumber: 'IR-26-00199',
  status: 'screened-in',
  statusLabel: 'Screened in',
  decision: 'screen-in',
  decidedByName: 'SYN Case Supervisor',
  investigationId: CASE.id,
  availableActions: [],
};

export const USEFUL_LINKS = [
  { label: 'Screening guidelines', url: 'https://example.org/screening', icon: 'local_library' },
  { label: 'Policy and procedures', url: 'https://example.org/policy', icon: 'topic' },
  { label: 'Forms and templates', url: 'https://example.org/forms', icon: 'file_present' },
  { label: 'Training and resources', url: '/app/search', icon: 'school' },
];

/** The intake worker's mocks; `links` are the agency's Useful Links (none by default). */
export async function mockIntakeWorker(page: Page, links: readonly unknown[] = []): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/platform/session') return route.fulfill({ json: INTAKE_WORKER });
    if (path === '/work/queue') return route.fulfill({ json: INTAKE_QUEUE });
    if (path === '/intake/reports') return route.fulfill({ json: INTAKE_ROWS });
    if (path === `/intake/reports/${INTAKE_RECORD.id}`) return route.fulfill({ json: INTAKE_RECORD });
    if (path === '/work/ui-settings')
      return route.fulfill({ json: { sectionMenu: 'vertical', helpLinks: [], usefulLinks: links } });
    return route.fallback();
  });
}
