import { expect, type Page, test } from '@playwright/test';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 257 (look kit rollout): the workload page and one worker's view, with the header
 * drawing, the figures as KPI tiles, the open work by type as a donut and status pills in the
 * grids. The names of the figures and columns are those of increments 165 and 197.
 * Mockups 2026-11-06: the page is "My Team" with tabs (Team Overview, Assignments, Workload; no
 * Performance without a source), four overview tiles, Team Workload by Member and the Assignment
 * Actions. Zero WCAG 2.2 AA violations at every project width and in all seven themes. Synthetic
 * data only.
 */
const CW = {
  userId: 'syn-user-0257',
  displayName: 'SYN Load Worker',
  roles: ['Case worker'],
  unit: 'SYN Team A',
  counts: { investigation: 2, 'service-case': 1 },
  bySubKind: { investigation: { ir: 2 }, 'service-case': { 'in-home': 1 } },
  openItems: 3,
  overdue: 1,
  dueSoon: 1,
  pendingApprovals: 0,
  score: 5,
  standard: 4,
  percentOfStandard: 125,
  status: 'over',
  statusLabel: 'Over standard',
};
const TEAM = {
  unitId: 'syn-ou-team-a',
  units: [{ id: 'syn-ou-team-a', name: 'SYN Team A', level: 'unit' }],
  dueSoonDays: 3,
  workers: [
    CW,
    {
      ...CW,
      userId: 'syn-user-0258',
      displayName: 'SYN Calm Worker',
      counts: { intake: 2 },
      bySubKind: { intake: { cps: 2 } },
      openItems: 2,
      overdue: 0,
      dueSoon: 0,
      score: 2,
      standard: 10,
      percentOfStandard: 20,
      status: 'within',
      statusLabel: 'Within standard',
    },
  ],
};
const DETAIL = {
  worker: CW,
  dueSoonDays: 3,
  items: [
    {
      kind: 'investigation',
      subKind: 'ir',
      recordId: 'syn-inv-0257',
      number: 'CPS-26-02571',
      status: 'open',
      link: '/app/investigation/cases/syn-inv-0257',
      move: 'reassign-investigation',
      openedAt: '2026-10-20T15:00:00.000Z',
      weight: 1,
      nextDueAt: '2026-10-30T15:00:00.000Z',
      overdue: 1,
      dueSoon: 0,
    },
  ],
  due: [
    {
      id: 'syn-timer-257',
      label: 'SYN face-to-face contact',
      dueAt: '2026-10-30T15:00:00.000Z',
      state: 'overdue',
      recordId: 'syn-inv-0257',
      number: 'CPS-26-02571',
      link: '/app/investigation/cases/syn-inv-0257',
    },
  ],
};

async function setUp(page: Page) {
  await mockApi(page);
  await page.route('**/api/v1/work/workload**', (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path.endsWith('/work/workload') ? TEAM : DETAIL });
  });
}

async function openRail(page: Page) {
  const toggle = page.locator('.rail-toggle[aria-expanded="false"]');
  if (await toggle.count()) await toggle.first().click();
}

test('My Team: the overview tiles, members by workload and the assignment actions', async ({ page }) => {
  await setUp(page);
  await page.goto('/app/work/workload');
  // Mockups 2026-11-06: the team header, three tabs (Performance has no source, so none).
  await expect(page.getByRole('heading', { name: 'My Team', level: 1 })).toBeVisible();
  const tabs = page.getByRole('tablist', { name: 'My Team views' });
  await expect(tabs.getByRole('tab')).toHaveText(['Team Overview', 'Assignments', 'Workload']);
  await expect(tabs.getByRole('tab', { name: 'Team Overview' })).toHaveAttribute('aria-selected', 'true');
  const tiles = page.getByRole('group', { name: 'Team overview figures' });
  for (const [label, value] of [
    ['Team members', '2'],
    ['Active cases', '3'],
    ['Due in 3 days', '1'],
    ['Overdue', '1'],
  ] as const)
    await expect(tiles.getByText(label, { exact: true }).locator('..')).toContainText(value);
  const members = page.getByRole('table', { name: 'Team workload by member' });
  const load = members.getByRole('row').filter({ hasText: 'SYN Load Worker' });
  await expect(load.getByRole('link', { name: 'SYN Load Worker' })).toHaveAttribute(
    'href',
    `/app/work/workload/${CW.userId}`,
  );
  await expect(load.locator('.ds-pill.tone-error')).toHaveText('1');
  await expect(load.getByText('Over standard (125%)')).toBeVisible();
  await expect(members.getByText('Within standard (20%)')).toBeVisible();
  const actions = page.getByRole('region', { name: 'Assignment Actions' });
  await expect(actions.getByRole('button', { name: 'Reassign case' })).toBeVisible();
  await expect(actions.getByRole('button', { name: 'Manage workload' })).toBeVisible();
  await expectAccessible(page);
  // Reassign case opens Assignments, where a name leads to the worker's Reassign buttons.
  await actions.getByRole('button', { name: 'Reassign case' }).click();
  await expect(tabs.getByRole('tab', { name: 'Assignments' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('table', { name: 'Team assignments' })).toBeVisible();
  await expectAccessible(page);
  // "View all team members" opens the Workload tab.
  await tabs.getByRole('tab', { name: 'Team Overview' }).click();
  await page.getByRole('button', { name: 'View all team members' }).click();
  await expect(tabs.getByRole('tab', { name: 'Workload' })).toHaveAttribute('aria-selected', 'true');
});

test('workload: KPI tiles, the team donut and the caseload pills', async ({ page }) => {
  await setUp(page);
  await page.goto('/app/work/workload');
  await expect(page.getByRole('heading', { name: 'My Team', level: 1 })).toBeVisible();
  await page.getByRole('tab', { name: 'Workload' }).click();
  const kpis = page.getByRole('group', { name: 'Team at a glance' });
  await expect(kpis.getByText('Team members', { exact: true }).locator('..')).toContainText('2');
  await expect(kpis.getByText('Items past due', { exact: true }).locator('..')).toContainText('1');
  await expect(page.getByRole('cell', { name: 'Over standard (125%)' }).locator('.pill')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Within standard (20%)' }).locator('.pill')).toBeVisible();
  await openRail(page);
  const rail = page.getByRole('complementary', { name: 'Workload at a glance' });
  await expect(rail.getByRole('heading', { name: 'Open work by type' })).toBeVisible();
  await expect(rail.getByText('CPS cases')).toBeVisible();
  await expect(rail.getByText('Intake reports')).toBeVisible();
  await expectAccessible(page);
});

test('worker view: KPI tiles, the items donut and the due pills', async ({ page }) => {
  await setUp(page);
  await page.goto(`/app/work/workload/${CW.userId}`);
  await expect(page.getByRole('heading', { name: 'SYN Load Worker', level: 1 })).toBeVisible();
  const kpis = page.getByRole('group', { name: 'Workload figures' });
  await expect(kpis.getByText('Over standard (125%)')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'SYN face-to-face contact' })).toBeVisible();
  await expect(page.locator('td[data-label="State"] .pill')).toHaveText('Overdue');
  await expect(page.getByRole('button', { name: 'Reassign CPS-26-02571' })).toBeVisible();
  await openRail(page);
  const rail = page.getByRole('complementary', { name: 'Workload at a glance' });
  await expect(rail.getByRole('heading', { name: 'Open items by type' })).toBeVisible();
  await expectAccessible(page);
});

test('My Team: the overview in all seven themes, dark and high contrast included', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'the themes are checked once, at 1440px');
  await page.setViewportSize({ width: 1440, height: 900 });
  await setUp(page);
  await page.goto('/app/work/workload');
  await expect(page.getByRole('table', { name: 'Team workload by member' })).toBeVisible();
  for (const theme of ['blue', 'green', 'orange', 'north', 'light', 'dark', 'contrast']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await expectAccessible(page);
  }
});
