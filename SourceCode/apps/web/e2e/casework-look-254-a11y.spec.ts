import { expect, type Page, test } from '@playwright/test';
import { SERVICE_CASE_NEW, SERVICE_CASE_OPEN } from './fixtures-casework';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { OOH_SUMMARY } from './fixtures-ooh-244';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';
import { showRail } from './rail';

/**
 * Increment 254 (look kit rollout, docs/design/look-kit.md): the service case module on the kit.
 * The list (page header with art, KPI row, status tiles and pills, "Cases at a glance" rail), the
 * record (breadcrumb, highlight header with the fact strip and Print, numbered section menu,
 * banded section cards, the case rail with the week at a glance and the out-of-home donut card)
 * and the section pages (bands, empty states with an illustration, pills in the grids). Zero WCAG
 * 2.2 AA violations at 1440, 1024, 768 and 390. Synthetic data only, with a fixed clock.
 */
test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(new Date('2026-11-05T15:00:00'));
  await mockApi(page);
});

const openCase = async (page: Page, id: string) => {
  await page.goto(`/app/casework/cases/${id}`);
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible({ timeout: 20_000 });
};

test('the service case list: header art, figures, status pills and the rail', async ({ page }) => {
  await page.goto('/app/casework');
  await expect(page.getByRole('heading', { name: 'Service cases', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link')).toHaveText(
    'Workspace',
  );
  const figures = page.getByRole('group', { name: 'This list at a glance' });
  await expect(figures).toContainText('Next step within 7 days');
  await expect(figures).toContainText('Opened in the last 30 days');
  const grid = page.getByRole('table', { name: 'Service cases' });
  await expect(grid.locator('.pill', { hasText: 'To be assigned' })).toBeVisible();
  await expect(grid.locator('.pill', { hasText: 'Open' })).toBeVisible();
  await showRail(page, 'Cases at a glance');
  const rail = page.getByRole('complementary', { name: 'Cases at a glance' });
  await expect(rail.getByRole('heading', { name: 'Next steps this week' })).toBeVisible();
  await expect(rail.getByRole('listitem').filter({ hasText: 'Thursday, November 5' })).toHaveAttribute(
    'aria-current',
    'date',
  );
  await expect(rail.getByRole('list', { name: 'Cases by status: 2 Total cases' })).toBeVisible();
  await expect(rail.getByRole('region', { name: /^Priority alerts/ })).toContainText(
    'Waiting for a family worker',
  );
  await expect(rail.getByRole('region', { name: 'Opened last' })).toContainText('SVC-26-00002');
  await expectAccessible(page);
});

test('the record: breadcrumb, highlight header, numbered menu, bands and the case rail', async ({ page }) => {
  await openCase(page, SERVICE_CASE_OPEN.id);
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(crumbs.getByRole('link', { name: 'Service cases' })).toHaveAttribute('href', '/app/casework');
  const header = page.getByRole('region', { name: /^Case SVC-/ });
  for (const fact of [
    'Head of household',
    'Family worker',
    'Status / Decision',
    'Opened',
    'Services started',
  ])
    await expect(header.getByText(fact, { exact: true })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Print the case' })).toBeVisible();
  const menu = page.getByRole('tablist', { name: 'Case sections' });
  await expect(menu.locator('.num').first()).toHaveText('1');
  await expect(page.locator('section.ds-card.ds-banded', { hasText: 'Persons' }).first()).toBeVisible();
  await showRail(page, 'Case at a glance');
  const rail = page.getByRole('complementary', { name: 'Case at a glance' });
  // No week at a glance on the record: its week buttons would share a name with the forms' Next and Previous.
  await expect(page.getByRole('button', { name: 'Show the week after' })).toHaveCount(0);
  await expect(rail.getByRole('heading', { name: 'What is due' })).toBeVisible();
  await expect(rail.locator('.ds-pill', { hasText: 'days left' })).toBeVisible();
  await expectAccessible(page);
  // The service plan section: the band and the pills of the versions grid.
  await page.getByRole('tab', { name: 'Service plan' }).click();
  await expect(page.locator('section.ds-card.ds-banded', { hasText: 'Service plan' }).first()).toBeVisible();
  await expect(
    page.getByRole('table', { name: 'Service plan versions' }).locator('.ds-pill').first(),
  ).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Service log' }).click();
  await expect(page.locator('section.ds-card.ds-banded', { hasText: 'Service log' }).first()).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Closure' }).click();
  await expect(page.locator('section.ds-card.ds-banded', { hasText: 'Decision' }).first()).toBeVisible();
  await expectAccessible(page);
});

test('section pages with nothing yet show an empty state with an illustration', async ({ page }) => {
  await openCase(page, SERVICE_CASE_NEW.id);
  await page.getByRole('tab', { name: 'Service plan' }).click();
  const empty = page.locator('ds-empty-state', { hasText: 'No service plan yet.' });
  await expect(empty).toBeVisible();
  await expect(empty.locator('ds-illustration')).toHaveAttribute('aria-hidden', 'true');
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  await expect(
    page.locator('ds-empty-state', { hasText: 'No child on this case has been removed from home.' }),
  ).toBeVisible();
  await expectAccessible(page);
});

test('a child in care: the out-of-home rail uses the kit donut card; sections keep their bands', async ({
  page,
}) => {
  await page.route('**/api/v1/casework/cases/*/out-of-home/summary', (route) =>
    route.fulfill({ json: OOH_SUMMARY }),
  );
  await openCase(page, SERVICE_CASE_IN_CARE.id);
  await showRail(page, 'Case at a glance');
  const rail = page.getByRole('complementary', { name: 'Case at a glance' });
  const donut = rail.locator('ds-donut-card', { hasText: 'Requirements' });
  await expect(
    donut.getByRole('list', { name: 'Requirements for Avery Testcase: 15 Requirements' }),
  ).toBeVisible();
  await expect(rail.getByRole('region', { name: 'Out-of-home entry checklist' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  await expect(page.locator('section.ds-card.ds-banded', { hasText: 'Removal and placement' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Permanency' }).click();
  await expect(page.locator('section.ds-card.ds-banded', { hasText: 'Permanency plans' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Case plan' }).click();
  await expect(page.locator('section.ds-card.ds-banded').first()).toBeVisible();
  await expectAccessible(page);
});
