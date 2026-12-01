import { expect, type Page, test } from '@playwright/test';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 165: the supervisor workload view and one worker's items, zero WCAG 2.1 AA violations at
 * desktop and 390 px (both projects). Synthetic data.
 */
const worker = (over: Record<string, unknown> & { userId: string }) => ({
  roles: ['Case worker'],
  unit: 'SYN Team A',
  counts: {},
  bySubKind: {},
  openItems: 0,
  overdue: 0,
  dueSoon: 0,
  pendingApprovals: 0,
  score: 0,
  standard: null,
  percentOfStandard: null,
  status: 'no-standard',
  statusLabel: 'No standard set',
  ...over,
});
const CW = worker({
  userId: 'syn-user-0005',
  displayName: 'SYN Case Worker',
  counts: { investigation: 2, 'service-case': 1, placement: 1 },
  bySubKind: {
    investigation: { ir: 1, ar: 1 },
    'service-case': { 'in-home': 1 },
    placement: { 'foster-family': 1 },
  },
  openItems: 4,
  overdue: 1,
  dueSoon: 2,
  pendingApprovals: 1,
  score: 4.5,
  standard: 4,
  percentOfStandard: 113,
  status: 'over',
  statusLabel: 'Over standard',
});
const TEAM = {
  unitId: 'syn-ou-team-a',
  units: [
    { id: 'syn-ou-team-a', name: 'SYN Team A', level: 'unit' },
    { id: 'syn-ou-team-b', name: 'SYN Team B', level: 'unit' },
  ],
  dueSoonDays: 3,
  workers: [
    CW,
    worker({
      userId: 'syn-user-0006',
      displayName: 'SYN Intake Worker',
      roles: ['Intake worker'],
      counts: { intake: 3 },
      bySubKind: { intake: { cps: 3 } },
      openItems: 3,
      score: 3,
      standard: 10,
      percentOfStandard: 30,
      status: 'within',
      statusLabel: 'Within standard',
    }),
  ],
};
const item = (over: Record<string, unknown>) => ({
  status: 'open',
  openedAt: '2026-10-20T15:00:00.000Z',
  weight: 1,
  nextDueAt: null,
  overdue: 0,
  dueSoon: 0,
  ...over,
});
const DETAIL = {
  worker: CW,
  dueSoonDays: 3,
  items: [
    item({
      kind: 'investigation',
      subKind: 'ir',
      recordId: 'syn-inv-0001',
      number: 'CPS-26-00041',
      link: '/app/investigation/cases/syn-inv-0001',
      move: 'reassign-investigation',
      weight: 2,
      nextDueAt: '2026-10-30T15:00:00.000Z',
      overdue: 1,
    }),
    item({
      kind: 'investigation',
      subKind: 'ar',
      recordId: 'syn-inv-0002',
      number: 'CPS-26-00042',
      status: 'assigned',
      link: '/app/investigation/cases/syn-inv-0002',
      move: 'assign-investigation',
    }),
    item({
      kind: 'service-case',
      subKind: 'in-home',
      recordId: 'syn-svc-0001',
      number: 'SVC-26-00007',
      link: '/app/casework/cases/syn-svc-0001',
      move: 'reassign-service',
    }),
    item({
      kind: 'placement',
      subKind: 'foster-family',
      recordId: 'syn-plc-0001',
      number: 'SVC-26-00007',
      status: 'approved',
      link: '/app/casework/cases/syn-svc-0001',
      move: null,
      weight: 0.5,
    }),
  ],
  due: [
    {
      id: 'syn-timer-1',
      label: 'SYN face-to-face contact',
      dueAt: '2026-10-30T15:00:00.000Z',
      state: 'overdue',
      recordId: 'syn-inv-0001',
      number: 'CPS-26-00041',
      link: '/app/investigation/cases/syn-inv-0001',
    },
    {
      id: 'syn-timer-2',
      label: 'SYN safety assessment',
      dueAt: '2026-11-02T15:00:00.000Z',
      state: 'due-soon',
      recordId: 'syn-inv-0001',
      number: 'CPS-26-00041',
      link: '/app/investigation/cases/syn-inv-0001',
    },
  ],
};
const ASSIGNEES = [
  {
    id: 'syn-user-0005',
    displayName: 'SYN Case Worker',
    role: 'Caseworker',
    caseload: 2,
    unit: 'SYN Team A',
  },
  {
    id: 'syn-user-0007',
    displayName: 'SYN Other Worker',
    role: 'Caseworker',
    caseload: 0,
    unit: 'SYN Team A',
  },
];

async function mockWorkload(page: Page, sent: { path: string; body: unknown }[]): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/work/workload') {
      const unit = url.searchParams.get('unit');
      return route.fulfill({
        json: unit === 'syn-ou-team-b' ? { ...TEAM, unitId: unit, workers: [] } : TEAM,
      });
    }
    if (path === `/work/workload/${CW.userId}`) return route.fulfill({ json: DETAIL });
    if (path === '/investigation/cases/assignees') return route.fulfill({ json: ASSIGNEES });
    if (route.request().method() === 'POST' && path.endsWith('/reassign')) {
      sent.push({ path, body: route.request().postDataJSON() });
      return route.fulfill({ status: 201, json: {} });
    }
    return route.fallback();
  });
}

test('Workload: a row per team member, counts, overdue, score against the standard in words', async ({
  page,
}) => {
  await mockApi(page);
  await mockWorkload(page, []);
  await page.goto('/app/work/workload');
  // Mockups 2026-11-06: the page is "My Team"; the 165 grid is on its Workload tab.
  await expect(page.getByRole('heading', { name: 'My Team', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Team', { exact: true })).toHaveValue('syn-ou-team-a');
  await expect(page.getByText('2 people, 1 over standard, 1 overdue item.')).toBeVisible();
  await page.getByRole('tab', { name: 'Workload' }).click();
  for (const name of ['Worker', 'CPS cases', 'Children in out-of-home care', 'Overdue', 'Caseload status'])
    await expect(page.getByRole('columnheader', { name, exact: true }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: '2 (IR 1, AR 1)' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Over standard (113%)' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '4.5 of 4' })).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Team', { exact: true }).selectOption('syn-ou-team-b');
  await expect(page.getByText('No one in this team carries')).toBeVisible();
  await expectAccessible(page);
});

test('Workload drill-down: items with weight and due date, and Reassign opens the dialog', async ({
  page,
}) => {
  const sent: { path: string; body: unknown }[] = [];
  await mockApi(page);
  await mockWorkload(page, sent);
  await page.goto('/app/work/workload');
  await page.getByRole('link', { name: 'SYN Case Worker' }).click();
  await expect(page.getByRole('heading', { name: 'SYN Case Worker', level: 1 })).toBeVisible();
  await expect(page.getByText('Over standard (113%)')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Reassign SVC-26-00007: moves with its case' }),
  ).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Assign CPS-26-00042' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'SYN face-to-face contact' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Reassign CPS-26-00041' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reassign CPS-26-00041' });
  await expect(dialog).toBeVisible();
  // The current worker is not offered.
  await expect(dialog.getByRole('option', { name: /SYN Case Worker/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Reassign' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Choose who takes the case.');
  await dialog.getByLabel('Assign to (required)').selectOption('syn-user-0007');
  await dialog.getByLabel(/^Why/).fill('SYN: balancing the team caseload');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Reassign' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('CPS-26-00041 reassigned to SYN Other Worker.')).toBeVisible();
  expect(sent).toEqual([
    {
      path: '/investigation/cases/syn-inv-0001/reassign',
      body: { workerId: 'syn-user-0007', note: 'SYN: balancing the team caseload' },
    },
  ]);
});
