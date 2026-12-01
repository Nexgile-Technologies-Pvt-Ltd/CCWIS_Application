import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { AR_CASE } from './fixtures-cps-ar';
import { CASE } from './fixtures-cps-ir';
import { SESSION } from './fixtures-session';
import { mockApi } from './mock-api';
import { showRail } from './rail';

/**
 * Increment 253 (look kit rollout, docs/design/look-kit.md): the CPS cases module on the kit. The
 * case list (page header with art and the case search, large figures, status tiles, the grid with
 * pills, the rail with the donut, alerts and recent activity), the case record (breadcrumb, the
 * accented header card with its facts, Print and the actions, the numbered section menu, the
 * banded section card, the rail) and the Assessments section (figures by status, status pills,
 * the banded new assessment card). Desktop at 1440px; tablets at 1024 and 768; the phone at 390.
 * Synthetic data only.
 */
async function wide(page: Page): Promise<void> {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
}

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();

/** A list with one case in each state the tiles count, so every figure and slice shows. */
const ROWS = [
  {
    id: CASE.id,
    caseNumber: CASE.caseNumber,
    pathway: 'ir',
    caseLabel: 'Investigation',
    status: 'open',
    disposition: null,
    worker: 'SYN Case Worker',
    supervisor: 'SYN Case Supervisor',
    startedAt: at(-28),
    acceptedAt: at(-27),
    focus: 'Avery T.',
    nextDue: { label: 'Face-to-face contact · CPS-26-00001', dueAt: at(-1) },
  },
  {
    id: AR_CASE.id,
    caseNumber: AR_CASE.caseNumber,
    pathway: 'ar',
    caseLabel: 'Family assessment',
    status: 'assigned',
    disposition: null,
    worker: 'SYN Case Worker',
    supervisor: 'SYN Case Supervisor',
    startedAt: at(-2),
    focus: 'Rowan A.',
    nextDue: { label: 'Face-to-face contact · AR-26-00001', dueAt: at(3) },
  },
  {
    id: 'syn-case-0253-c',
    caseNumber: 'CPS-26-00253',
    pathway: 'ir',
    caseLabel: 'Investigation',
    status: 'completed',
    disposition: 'unsubstantiated',
    worker: 'SYN Case Worker',
    supervisor: 'SYN Case Supervisor',
    startedAt: at(-70),
    acceptedAt: at(-69),
    completedAt: at(-5),
    focus: 'Sky C.',
    nextDue: null,
  },
];

async function serve(page: Page, search = false): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/investigation/cases?*', (route) => route.fulfill({ json: ROWS }));
  if (search)
    await page.route('**/api/v1/platform/session', (route) =>
      route.fulfill({
        json: { ...SESSION, permissions: { ...SESSION.permissions, 'search.global.read': 'read' } },
      }),
    );
}

test('the CPS case list: header, figures, status tiles, grid with pills and the rail', async ({ page }) => {
  test.slow();
  await wide(page);
  await serve(page, true);
  await page.goto('/app/investigation');
  await expect(page.getByRole('heading', { level: 1, name: 'CPS cases' })).toBeVisible();
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(crumbs.getByRole('link', { name: 'Workspace' })).toHaveAttribute('href', '/app/home');
  await expect(page.getByRole('link', { name: 'Search cases' })).toHaveAttribute(
    'href',
    '/app/search?type=case',
  );
  await expect(page.getByRole('tab', { name: 'My cases' })).toHaveAttribute('aria-selected', 'true');
  const glance = page.getByRole('group', { name: 'This list at a glance' });
  for (const name of ['Next step within 7 days', 'Started in the last 30 days', 'No worker yet'])
    await expect(glance.getByText(name, { exact: true })).toBeVisible();
  const tiles = page.getByRole('group', { name: 'Cases summary' });
  await expect(tiles.getByRole('button')).toHaveCount(5);
  await expect(tiles.getByRole('button', { name: /^Not yet accepted 1/ })).toBeVisible();
  // Status and next due read as pills; the grid keeps its tools.
  await expect(page.getByRole('heading', { level: 2, name: /^Case list/ })).toBeVisible();
  await expect(page.locator('td .pill', { hasText: 'Assigned, not accepted' })).toHaveCount(1);
  await expect(page.locator('td .pill', { hasText: /overdue/ })).toHaveCount(1);
  // Unified pass (U-GRID): the column filters sit behind the grid's Filters button.
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Filters', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(page.getByRole('textbox', { name: 'Filter Status' })).toBeVisible();
  await expectAccessible(page);

  // Choosing a status tile still filters the grid.
  await tiles.getByRole('button', { name: /^Completed 1/ }).click();
  await expect(page.getByRole('link', { name: 'CPS-26-00253' }).first()).toBeVisible();

  await showRail(page, 'CPS cases at a glance');
  const rail = page.getByRole('complementary', { name: 'CPS cases at a glance' });
  const legend = rail.getByRole('list', { name: 'Cases by status: 3 Total cases' });
  await expect(legend.getByRole('listitem')).toHaveCount(3);
  await expect(rail.getByRole('heading', { name: /^Priority alerts/ })).toBeVisible();
  await expect(rail.getByText('Next step overdue')).toBeVisible();
  await expect(rail.getByText('1 case assigned and not accepted.')).toBeVisible();
  // Recent activity: the latest dated event of each case, newest first.
  const recent = rail.getByRole('heading', { name: 'Recent activity' }).locator('xpath=ancestor::section[1]');
  await expect(recent.getByRole('link').first()).toHaveText(AR_CASE.caseNumber);
  await expect(recent.getByText(/Completed/)).toBeVisible();
  await expectAccessible(page);
});

test('the case list hides the case search without the search permission', async ({ page }) => {
  await serve(page);
  await page.goto('/app/investigation');
  await expect(page.getByRole('heading', { level: 1, name: 'CPS cases' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Search cases' })).toHaveCount(0);
});

test('the case record: breadcrumb, header card, numbered menu, banded section and rail', async ({ page }) => {
  test.slow();
  await wide(page);
  await serve(page);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`Case ${CASE.caseNumber}`);
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(crumbs.getByRole('link', { name: 'CPS cases' })).toHaveAttribute('href', '/app/investigation');
  await expect(crumbs.getByText(CASE.caseNumber)).toHaveAttribute('aria-current', 'page');
  const header = page.locator('ds-record-header section');
  await expect(header).toHaveClass(/highlight/);
  for (const fact of ['Worker', 'Supervisor', 'Opened', 'Report', 'Status / Decision', 'Disposition'])
    await expect(header.getByText(fact, { exact: true })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Print investigation summary' })).toHaveClass(/accent/);
  await expect(header.getByRole('button', { name: 'Request completion' })).toHaveClass(/primary/);
  // Increment 225's Case Connect stays in the header.
  await expect(header.getByRole('button', { name: 'Case Connect' })).toBeVisible();
  const menu = page.getByRole('tablist', { name: 'Record sections' });
  await expect(menu.locator('.num').first()).toHaveText('1');
  await expect(page.getByRole('heading', { level: 2, name: 'Contacts and visits' })).toBeVisible();
  await page.getByRole('tab', { name: 'Maltreatment allegation', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Maltreatment allegation' })).toBeVisible();
  await expectAccessible(page);

  await showRail(page, 'Case at a glance');
  const rail = page.getByRole('complementary', { name: 'Case at a glance' });
  await expect(rail.getByRole('list', { name: 'Case at a glance figures' })).toBeVisible();
  await expect(rail.getByRole('heading', { name: /^Alerts and flags/ })).toBeVisible();
  await expect(rail.getByRole('heading', { name: /^Household/ })).toBeVisible();
  await expect(rail.getByRole('heading', { name: 'Recent activity' })).toBeVisible();
  await expect(rail.getByText(/h overdue|d overdue/).first()).toBeVisible();
  await expectAccessible(page);
});

test('assessments on a CPS case: figures by status, status pills and the new assessment card', async ({
  page,
}) => {
  await wide(page);
  await serve(page);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Assessments' })).toBeVisible();
  const figures = page.getByRole('group', { name: 'Assessments at a glance' });
  await expect(figures.getByText('On this case', { exact: true })).toBeVisible();
  await expect(figures.getByText('Review', { exact: true })).toBeVisible();
  const grid = page.getByRole('table', { name: 'Assessments on this case' });
  await expect(grid.locator('ds-status-chip').first()).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'New assessment' })).toBeVisible();
  await expect(page.getByLabel('Instrument')).toBeVisible();
  await expectAccessible(page);
});
