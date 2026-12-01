import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { courtView } from './fixtures-court';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { pickSection } from './sub-sections';

/** UI refinement 2026-11-17: the Court parts are tabs; open one by its name. */
const courtTab = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('tab', { name: new RegExp('^' + name) }).click();

/**
 * Increment 258 (look kit rollout): Court, ICPC and ICWA on the kit. The Court sub-sections as
 * banded cards, the 30-day hearing banner as a priority alert that moves to the hearing grid,
 * status pills in the grids and the kit empty state; the ICPC requests page with its header
 * drawing and primary action, KPI tiles, status tiles that filter, and the rail; each ICPC request
 * on the case as a record header card with the numbered section menu; the ICWA banded card. Zero
 * WCAG 2.2 AA violations at 1440, 1024, 768 and 390. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const BANNER = 'SYN: an upcoming hearing within 30 days and the petition is not filed yet';

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

const caseTab = async (page: Page, tab: string) => {
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await pickSection(page, 'tab', { name: tab });
};

test('Court: banded sub-sections, the hearing alert, pills and the empty state', async ({ page }) => {
  const view = courtView(CASE_ID, true);
  await page.route(`**/api/v1/court/cases/${CASE_ID}`, (route) =>
    route.fulfill({
      json: { ...view, hearingAlerts: [{ message: BANNER, tone: 'warning', hearingIds: ['h2'] }] },
    }),
  );
  await caseTab(page, 'Court');
  for (const name of ['Petition Details', 'Hearing Details', 'Court Order', 'Legal Custody', 'TPR']) {
    await courtTab(page, name);
    await expect(page.getByRole('heading', { name, exact: true, level: 3 })).toBeVisible();
  }
  await courtTab(page, 'Hearing Details');

  const alerts = page.getByRole('region', { name: 'Upcoming hearings' });
  await expect(alerts.getByText(BANNER)).toBeVisible();
  await alerts.getByRole('button', { name: /Upcoming hearing/ }).click();
  await expect(page.locator('#hearing-grid')).toBeFocused();

  const hearings = page.getByRole('table', { name: 'Hearings', exact: true });
  await expect(hearings.locator('.pill', { hasText: 'Concluded' }).first()).toBeVisible();
  await courtTab(page, 'Legal Custody');
  await expect(page.getByText('Please select the child to view Legal Custody Information')).toBeVisible();
  await expectAccessible(page);
});

test('Court: no petition and no hearing show the kit empty states', async ({ page }) => {
  const view = courtView(CASE_ID, true);
  await page.route(`**/api/v1/court/cases/${CASE_ID}`, (route) =>
    route.fulfill({ json: { ...view, petitions: [], hearingAlerts: [] } }),
  );
  await caseTab(page, 'Court');
  await expect(page.getByText('No petitions recorded.')).toBeVisible();
  await courtTab(page, 'Hearing Details');
  await expect(page.getByText('No hearings yet.')).toBeVisible();
  await courtTab(page, 'Court Order');
  await expect(page.getByText('No concluded hearings yet.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Petitions' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Upcoming hearings' })).toHaveCount(0);
  await expectAccessible(page);
});

test('ICPC requests: header, KPI tiles, status tiles, rail and the register action', async ({ page }) => {
  await page.goto('/app/icpc');
  await expect(page.getByRole('heading', { level: 1, name: 'ICPC requests' })).toBeVisible();
  const kpis = page.getByRole('group', { name: 'Outgoing requests at a glance' });
  await expect(kpis.getByText('Waiting for your review')).toBeVisible();
  await expect(kpis.getByText('With the receiving state')).toBeVisible();

  const tiles = page.getByRole('group', { name: 'ICPC requests summary' });
  await tiles.getByRole('button', { name: /Sent to the receiving state/ }).click();
  await expect(page.getByRole('heading', { name: /ICPC-26-00002/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /ICPC-26-00005/ })).toHaveCount(0);
  await tiles.getByRole('button', { name: /Placement denied/ }).click();
  await expect(page.getByText('No request has this status.')).toBeVisible();
  await tiles.getByRole('button', { name: /Placement denied/ }).click();
  await expect(page.getByRole('heading', { name: /ICPC-26-00005/ })).toBeVisible();

  const show = page.getByRole('button', { name: /^Show requests at a glance/i });
  if (await show.isVisible()) await show.click();
  const rail = page.getByRole('complementary', { name: /requests at a glance/i });
  await expect(rail.getByRole('link', { name: /Waiting for your review/ })).toBeVisible();
  await expect(rail.getByRole('heading', { name: 'Requests by status' })).toBeVisible();
  await expect(rail.getByRole('heading', { name: 'Recent activity' })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'New incoming request' }).click();
  await expect(page.getByLabel('Sending state', { exact: true })).toBeFocused();
});

test('ICPC on the case: record header cards and the numbered section menu', async ({ page }) => {
  await caseTab(page, 'Interstate (ICPC)');
  const card = page.getByRole('region', { name: 'Interstate placement (ICPC)' });
  const menu = card.getByRole('navigation', { name: 'Interstate placement requests' });
  await expect(menu).toBeVisible();
  const header = card.getByRole('heading', { level: 3, name: /ICPC-26-00002/ });
  await expect(header).toBeVisible();
  await expect(card.getByText('Receiving state', { exact: true }).first()).toBeVisible();
  await pickSection(menu, 'button', { name: /ICPC-26-00180/ });
  await expect(card.getByRole('heading', { level: 3, name: /ICPC-26-00180/ })).toBeFocused();
  await pickSection(menu, 'button', { name: 'New request' });
  await expect(page.getByRole('group', { name: 'New interstate placement request' })).toBeVisible();
  await expectAccessible(page);
});

test('ICWA: the banded section card', async ({ page }) => {
  await caseTab(page, 'ICWA');
  await expect(page.getByRole('heading', { name: 'Indian Child Welfare Act' })).toBeVisible();
  await expect(
    page.locator('section.ds-banded', { hasText: 'Indian Child Welfare Act' }).first(),
  ).toBeVisible();
  await expectAccessible(page);
});
