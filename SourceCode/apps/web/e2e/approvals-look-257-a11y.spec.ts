import { expect, type Page, test } from '@playwright/test';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 257 (look kit rollout, Approvals and workload): the approval inbox's KPI tiles (per
 * queue group, overdue, assigned to me), the decision buttons of the grid (same names), the grid
 * kept on Cases with its columns, and the rail (donut by kind, priority alerts, recent decisions).
 * Mockups 2026-11-06: the shield header, a fifth tile (Your submissions), the Removal tab, the
 * filter row with More filters (status tiles, kind chips) and Reset, and All pending as a table
 * with sortable headers, due and status pills, the decision button and a "More actions" menu
 * (Return or Reject). Zero WCAG 2.2 AA violations at every project width and in all seven themes.
 * Synthetic data only.
 */
const HOUR = 3_600_000;
const iso = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const item = (over: Record<string, unknown>) => ({
  version: 0,
  ownSubmission: false,
  submittedByName: 'SYN Caseworker One',
  assignedTo: null,
  assignedToMe: false,
  assignedToName: null,
  reference: null,
  comments: null,
  within: null,
  submittedAt: iso(-20),
  columns: null,
  ...over,
});
const ROWS = [
  item({
    id: 'SYN-ap-257-1',
    kind: 'investigation.assessment',
    group: 'assessment',
    event: 'Assessment review',
    title: 'Safety assessment · CPS-26-02571',
    summary: 'Result: unsafe',
    dueAt: iso(-5),
    link: '/app/investigation/cases/SYN-case-2571',
    within: { hours: 24, reason: 'Unsafe safety decision', by: iso(-2) },
  }),
  item({
    id: 'SYN-ap-257-2',
    kind: 'casework.removal',
    group: 'case',
    event: 'Removal review',
    title: 'Child removal · SVC-26-02572',
    summary: 'SYN two children left a day early',
    dueAt: iso(6),
    link: '/app/casework/cases/SYN-case-2572',
    assignedTo: 'syn-user-0001',
    assignedToMe: true,
    assignedToName: 'SYN Admin One',
  }),
  item({
    id: 'SYN-ap-257-3',
    kind: 'casework.case-plan',
    group: 'other',
    event: 'Case plan review',
    title: 'Case plan · SVC-26-02573',
    summary: 'Version 2',
    dueAt: null,
    link: '/app/casework/cases/SYN-case-2573',
    ownSubmission: true,
  }),
];
const HISTORY = [
  item({
    id: 'SYN-ap-257-old',
    kind: 'casework.removal',
    group: 'case',
    event: 'Removal review',
    title: 'Child removal · SVC-26-02570',
    summary: 'SYN decided',
    dueAt: null,
    link: '/app/casework/cases/SYN-case-2570',
    status: 'approved',
    decidedByName: 'SYN Supervisor One',
    decidedAt: iso(-3),
  }),
];

async function openRail(page: Page) {
  const toggle = page.locator('.rail-toggle[aria-expanded="false"]');
  if (await toggle.count()) await toggle.first().click();
}

async function setUp(page: Page) {
  const decisions: unknown[] = [];
  await mockApi(page);
  await page.route('**/api/v1/work/approvals', (route) => route.fulfill({ json: ROWS }));
  await page.route('**/api/v1/work/approvals/history', (route) => route.fulfill({ json: HISTORY }));
  await page.route('**/api/v1/work/approvals/*/decide', async (route) => {
    decisions.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { ok: true } });
  });
  await page.goto('/app/work/approvals');
  return decisions;
}

test('approvals: header, KPI tiles, the table with due and status pills, the grid buttons kept', async ({
  page,
}) => {
  const decisions = await setUp(page);
  // Mockups 2026-11-06: the shield header, its breadcrumb and five KPI tiles.
  await expect(page.getByRole('heading', { name: 'Approval Queue', level: 1 })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Workspace' }),
  ).toBeVisible();
  const kpis = page.getByRole('group', { name: 'Approvals at a glance' });
  for (const [label, value] of [
    ['Case decisions', '1'],
    ['Assessments', '1'],
    ['Other', '1'],
    ['Overdue', '1'],
    ['Assigned to me', '1'],
    ['Your submissions', '1'],
  ] as const)
    await expect(kpis.getByText(label, { exact: true }).locator('..')).toContainText(value);
  await expect(kpis.getByText('Finance', { exact: true })).toHaveCount(0);

  // The tabs keep their names, with Removal for the removal decisions; All pending is the table,
  // the earliest due first.
  const tabs = page.getByRole('tablist', { name: 'Which approvals' });
  await expect(tabs.getByRole('tab', { name: 'All pending (3)' })).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.getByRole('tab', { name: 'Removal (1)' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Pending approvals' });
  for (const name of [
    'ID / Case',
    'Type',
    'Submitted by',
    'Submitted date & time',
    'Due date',
    'Status',
    'Action',
  ])
    await expect(table.getByRole('columnheader', { name, exact: true })).toBeVisible();
  const rows = table.getByRole('row');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1)).toContainText('Result: unsafe');
  const overdue = rows.filter({ hasText: 'Result: unsafe' });
  await expect(overdue.getByRole('link', { name: 'CPS-26-02571' })).toHaveAttribute(
    'href',
    '/app/investigation/cases/SYN-case-2571',
  );
  await expect(overdue.getByText('24 hour approval', { exact: true })).toBeVisible();
  await expect(overdue.getByText('5 h overdue', { exact: true })).toBeVisible();
  await expect(overdue.getByText('Pending approval', { exact: true })).toBeVisible();
  const mine = rows.filter({ hasText: 'left a day early' });
  await expect(mine.getByText('Assigned to you', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Your submission: Case plan · SVC-26-02573' }),
  ).toBeDisabled();
  await expect(page.getByText('No due time', { exact: true })).toBeVisible();
  // Sortable headers (on a phone, "Sort by"): Type ascending puts the case plan first.
  if (test.info().project.name === 'mobile-390')
    await page.getByLabel('Sort by').selectOption({ label: 'Type, ascending' });
  else await table.getByRole('button', { name: 'Type', exact: true }).click();
  await expect(table.getByRole('columnheader', { name: 'Type', exact: true })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await expect(rows.nth(1)).toContainText('Case plan');
  await expectAccessible(page);

  // More filters holds the status tiles and the kind chips; the search keeps the grid's name
  // (the live walks search first); Reset clears them.
  await page.getByRole('button', { name: 'More filters' }).click();
  const summary = page.getByRole('group', { name: 'Approvals summary' });
  await summary.getByRole('button', { name: /^Your submissions/ }).click();
  await expect(page.getByRole('button', { name: /^Approve / })).toHaveCount(0);
  await summary.getByRole('button', { name: /^Your submissions/ }).click();
  await page.getByRole('searchbox', { name: 'Search Approvals' }).fill('left a day early');
  await expect(rows.filter({ hasText: 'left a day early' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Approve Safety assessment/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Reset/ }).click();
  await expect(page.getByRole('searchbox', { name: 'Search Approvals' })).toHaveValue('');
  await expect(page.getByRole('button', { name: /^Approve Safety assessment/ })).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search Approvals' }).fill('left a day early');

  // The decision button opens the one decision dialog (249) and records the decision.
  await page.getByRole('button', { name: 'Approve Child removal · SVC-26-02572' }).click();
  const dialog = page.getByRole('dialog', { name: 'Please confirm decision : Approved' });
  await expect(dialog.getByText('(optional)')).toBeVisible();
  await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText('Approved: Child removal · SVC-26-02572')).toBeVisible();
  expect(decisions).toEqual([{ decision: 'approve' }]);
});

test('approvals: the kind chips, the row menu, the grid on Cases, and the rail', async ({ page }) => {
  await setUp(page);
  await page.getByRole('button', { name: 'More filters' }).click();
  const chips = page.getByRole('group', { name: 'Filter Approvals by kind' });
  const more = page.getByRole('button', { name: /^More actions: / });
  await chips.getByRole('button', { name: /^Case plan/ }).click();
  // Your own submission has no other decision, so no row menu.
  await expect(page.getByRole('button', { name: /^Your submission: / })).toHaveCount(1);
  await expect(more).toHaveCount(0);
  await chips.getByRole('button', { name: /^All/ }).click();
  await expect(more).toHaveCount(2);

  // The row menu holds Return or Reject, with its name kept (249); Escape closes it.
  await page.getByRole('button', { name: 'More actions: Safety assessment · CPS-26-02571' }).click();
  await expect(page.getByRole('button', { name: 'Return Safety assessment · CPS-26-02571' })).toBeFocused();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Return / })).toHaveCount(0);
  await page.getByRole('button', { name: 'More actions: Child removal · SVC-26-02572' }).click();
  await page.getByRole('button', { name: 'Return Child removal · SVC-26-02572' }).click();
  await expect(page.getByRole('dialog', { name: /^Please confirm decision/ })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

  // The Removal tab lists the removal decisions in the same table.
  await page.getByRole('tab', { name: 'Removal (1)' }).click();
  await expect(page.getByRole('table', { name: 'Pending approvals' }).getByRole('row')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Approve Child removal · SVC-26-02572' })).toBeVisible();

  await openRail(page);
  const rail = page.getByRole('complementary', { name: 'Queue at a glance' });
  await expect(rail.getByRole('heading', { name: 'Approvals by kind' })).toBeVisible();
  await expect(rail.getByText('Need a 24-hour decision')).toBeVisible();
  await expect(rail.getByRole('link', { name: 'Child removal · SVC-26-02570' })).toBeVisible();
  await expect(rail.getByText(/^Approved · by SYN Supervisor One/)).toBeVisible();
  await expectAccessible(page);

  // The priority alert opens its group's tab, where the grid keeps the CJAMS columns (156, 249).
  await rail.getByRole('button', { name: /Overdue: assessments/ }).click();
  await expect(page.getByRole('tab', { name: 'Assessments pending approval (1)' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    page.getByRole('columnheader', { name: '24 hour approval', exact: true }).first(),
  ).toBeAttached();
  await expect(page.getByRole('button', { name: 'Approve Safety assessment · CPS-26-02571' })).toBeVisible();
  await expectAccessible(page);
});

test('approvals: the queue in all seven themes, dark and high contrast included', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'the themes are checked once, at 1440px');
  await page.setViewportSize({ width: 1440, height: 900 });
  await setUp(page);
  await page.getByRole('button', { name: 'More filters' }).click();
  await page.getByRole('button', { name: 'More actions: Safety assessment · CPS-26-02571' }).click();
  for (const theme of ['blue', 'green', 'orange', 'north', 'light', 'dark', 'contrast']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await expectAccessible(page);
  }
});
