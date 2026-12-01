import { expect, test } from '@playwright/test';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** 27 synthetic reports, so the shared grid has three pages of ten. */
const REPORTS = Array.from({ length: 27 }, (_, i) => ({
  id: `0199c000-0000-7000-8000-0000000810${String(i).padStart(2, '0')}`,
  reportNumber: `IR-26-${String(800 + i).padStart(5, '0')}`,
  status: i % 3 === 0 ? 'screened-in' : 'draft',
  receivedAt: new Date(Date.UTC(2026, 9, 1 + (i % 14), 15)).toISOString(),
  channel: 'phone',
  decision: null,
  recommendedResponseHours: i % 2 ? 24 : null,
  screener: i % 2 ? 'SYN Intake Worker' : 'SYN Other Worker',
  // Screened-in reports opened a case (increment 119 counts those without one as closed at intake).
  investigationId: i % 3 === 0 ? `0199c000-0000-7000-8000-0000000820${String(i).padStart(2, '0')}` : null,
}));

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  // Registered after the general mock, so it answers first for the intake list.
  await page.route('**/api/v1/intake/reports**', (route) => route.fulfill({ json: REPORTS }));
});

test('the shell: CCWIS logo, common footer with Strategic MindZ, text size in the user menu, no theme list (increment 81; UI refresh phase 2; CW-ASMT-012)', async ({
  page,
}) => {
  await page.goto('/app/home');
  await expect(page.getByRole('img', { name: 'CCWIS, Child Welfare Information System' })).toBeVisible();
  const powered = page.getByRole('link', { name: /Strategic MindZ LLC/ });
  await expect(powered).toHaveAttribute('href', 'https://strategicmindz.com/');
  // UI refresh phase 2 (approved 2026-11-09): the theme and text size moved from a floating button into the user menu.
  await expect(page.getByRole('button', { name: 'Change the theme' })).toHaveCount(0);
  const menu = page.locator('ccwis-user-menu > button');
  await menu.click();
  const panel = page.getByRole('region', { name: 'Your account' });
  await expect(panel.getByRole('group', { name: 'Text size' })).toBeVisible();
  // CW-ASMT-012 (client): the theme list is not offered in the user menu.
  await expect(panel.getByRole('heading', { name: 'Theme' })).toHaveCount(0);
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(menu).toBeFocused();
});

test('a KPI tile shows its records below in the shared grid (increment 81)', async ({ page }) => {
  await page.goto('/app/home');
  const tile = page.getByRole('button', { name: /^Overdue items/ });
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Overdue items', level: 2 })).toBeVisible();
  await expect(
    page.getByRole('link', { name: /Face-to-face contact with alleged victim/ }).first(),
  ).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search Overdue items' })).toBeVisible();
  await expectAccessible(page);
  await tile.click();
  await expect(page.getByRole('heading', { name: 'Overdue items', level: 2 })).toHaveCount(0);
});

test('the intake grid: search, column filter, sort, page sizes 10/25/50/100 (increment 81)', async ({
  page,
}) => {
  await page.goto('/app/intake');
  await expect(page.getByText('Showing 1–10 of 27')).toBeVisible();
  await expect(page.getByText('Page 1 of 3')).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Showing 11–20 of 27')).toBeVisible();
  await page.getByLabel('Rows per page').selectOption('25');
  await expect(page.getByText('Showing 1–25 of 27')).toBeVisible();
  await expect(page.getByLabel('Rows per page').locator('option')).toHaveText(['10', '25', '50', '100']);

  await page.getByRole('searchbox', { name: 'Search Reports' }).fill('IR-26-00805');
  await expect(page.getByText('1 of 27 records')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search Reports' }).fill('');
  // Unified pass (U-GRID): the column filters sit behind the grid's Filters button.
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Filters', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await page.getByLabel('Filter Intake worker').fill('Other');
  await expect(page.getByText('14 of 27 records')).toBeVisible();

  if ((page.viewportSize()?.width ?? 1280) > 640) {
    const header = page.getByRole('columnheader', { name: /Report/ }).first();
    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'ascending');
  } else {
    // Small screens: the headers are hidden and the Sort by control sorts.
    await page.getByLabel('Sort by').selectOption({ label: 'Report, descending' });
  }
  await expectAccessible(page);
});

test('grid tools: status buttons, KPI tiles, Reset, Columns, compact rows, export, highlight (increment 82)', async ({
  page,
}) => {
  await page.goto('/app/intake');
  // KPI tiles over the list: choosing one shows its reports below.
  const tile = page
    .getByRole('group', { name: 'Reports summary' })
    .getByRole('button', { name: /^Screened in/ });
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('9 records')).toBeVisible();
  await tile.click();
  // Status buttons with counts.
  const status = page.getByRole('group', { name: 'Filter Reports by status' });
  await status.getByRole('button', { name: /^Draft/ }).click();
  await expect(page.getByText('18 of 27 records')).toBeVisible();
  // Search highlights matches; nothing matching offers Clear filters.
  await page.getByRole('searchbox', { name: 'Search Reports' }).fill('IR-26-0080');
  await expect(page.locator('mark').first()).toHaveText('IR-26-0080');
  await page.getByRole('searchbox', { name: 'Search Reports' }).fill('no such report');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByText('27 records')).toBeVisible();
  // Columns, compact rows and export.
  await page.getByRole('button', { name: 'Columns' }).click();
  await page.getByRole('group', { name: 'Show columns' }).getByLabel('Intake worker').uncheck();
  await expect(page.getByRole('columnheader', { name: /Intake worker/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Compact rows' }).click();
  await expect(page.getByRole('button', { name: 'Compact rows' })).toHaveAttribute('aria-pressed', 'true');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export CSV/ }).click();
  expect((await download).suggestedFilename()).toBe('reports.csv');
  await expectAccessible(page);
  // Reset clears search, status, filters, sort, page size and columns.
  await status.getByRole('button', { name: /^Draft/ }).click();
  await page.getByRole('button', { name: /^Reset/ }).click();
  await expect(page.getByText('27 records')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /Intake worker/ }).first()).toBeAttached();
});

test('approvals: KPI tiles over the shared grid with Approve and Return as row actions (increment 83)', async ({
  page,
}) => {
  await page.goto('/app/work/approvals');
  // Mockups 2026-11-06: on All pending the status tiles sit under More filters.
  await page.getByRole('button', { name: 'More filters' }).click();
  const summary = page.getByRole('group', { name: 'Approvals summary' });
  await expect(summary.getByRole('button', { name: /^Awaiting you/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Decide Screening decision/ })).toBeVisible();
  await page.getByRole('tab', { name: /Assessments pending approval/ }).click();
  await expect(page.getByRole('button', { name: /^Approve Safety assessment/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Return Safety assessment/ })).toBeVisible();
  await expectAccessible(page);
});

test('vendors: KPI tiles by status narrow the vendor cards (increment 83)', async ({ page }) => {
  await page.goto('/app/finance/vendors');
  const summary = page.getByRole('group', { name: 'Vendors summary' });
  await summary.getByRole('button', { name: /^Active/ }).click();
  await expect(page.getByRole('heading', { name: 'SYN Learning Center, LLC' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'SYN Family Services Co' })).toBeVisible();
  await expectAccessible(page);
});

test('My Work Queue (was Next up): group buttons with counts and pages of 10/25/50/100 (increment 84)', async ({
  page,
}) => {
  const item = (i: number, group: string) => ({
    id: `q${group}${i}`,
    group,
    kind: 'timer',
    title: `SYN task ${group} ${i}`,
    detail: '',
    dueAt: new Date(Date.now() + (group === 'overdue' ? -1 : 1) * 86_400_000).toISOString(),
    link: '/app/home',
  });
  const overdue = Array.from({ length: 18 }, (_, i) => item(i, 'overdue'));
  const fresh = Array.from({ length: 5 }, (_, i) => item(i, 'new'));
  await page.route('**/api/v1/work/queue', (route) =>
    route.fulfill({
      json: {
        groups: { overdue, today: [], new: fresh, upcoming: [], done: [] },
        counts: { overdue: 18, today: 0, awaitingApproval: 0, mySubmissionsPending: 0 },
      },
    }),
  );
  await page.goto('/app/home');
  const groups = page.getByRole('group', { name: 'Show in my work' });
  await expect(groups.getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Showing 1–10 of 23')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Pages of my work' })
    .getByRole('button', { name: 'Next page' })
    .click();
  await expect(page.getByText('Showing 11–20 of 23')).toBeVisible();
  await groups.getByRole('button', { name: /^New for you/ }).click();
  await expect(page.getByRole('navigation', { name: 'Pages of my work' })).toHaveCount(0);
  // Increment 252: the kit's Open button also names the task (for assistive technology), so take the title.
  await expect(page.getByText('SYN task new 4', { exact: true }).first()).toBeVisible();
  await expectAccessible(page);
});

test('the user menu: the name opens roles, team and Sign out; Escape closes it (increment 112)', async ({
  page,
}) => {
  await page.goto('/app/home');
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  const me = page.getByRole('button', { name: 'SYN Admin One' });
  await me.click();
  await expect(me).toHaveAttribute('aria-expanded', 'true');
  const panel = page.getByRole('region', { name: 'Your account' });
  await expect(panel.getByText('Administrator')).toBeVisible();
  await expect(panel.getByText('syn.admin1@example.test')).toBeVisible();
  await expect(panel.getByRole('link', { name: 'My profile' })).toHaveAttribute('href', '/app/profile');
  await expect(panel.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(me).toBeFocused();
});

test('after 28 idle minutes a warning offers to stay signed in (increment 126)', async ({ page }) => {
  await page.clock.install();
  await mockApi(page);
  await page.goto('/app/home');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const warning = page.getByRole('dialog', { name: 'Your session is about to end' });
  await expect(warning).toBeHidden();
  await page.clock.fastForward('28:10');
  await expect(warning).toBeVisible();
  await expect(warning).toContainText(/signed out in/);
  await expectAccessible(page);
  await warning.getByRole('button', { name: 'Stay signed in' }).click();
  await expect(warning).toBeHidden();
});
