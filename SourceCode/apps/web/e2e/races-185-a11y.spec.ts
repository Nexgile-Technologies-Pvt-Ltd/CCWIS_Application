import { expect, test, type Route } from '@playwright/test';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { courtView } from './fixtures-court';
import { REPORT_DRAFT } from './fixtures-cps-ir';
import { VALIDATIONS } from './fixtures-finance';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** UI refinement 2026-11-17: the Court parts are tabs; open one by its name. */
const courtTab = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('tab', { name: new RegExp('^' + name) }).click();

/**
 * Increment 185 (live re-walk follow-ups): the choice the worker made last wins over a slow
 * response (intake "Save and continue", the payments month), and a hearing outcome starts at the
 * scheduled time, not the day it is recorded. Zero WCAG 2.1 AA violations. Synthetic fixtures only.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

/** A response held back until the test releases it. */
function held() {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  return { gate, release };
}

test('intake: a save that finishes after the worker chose another tab leaves them there', async ({
  page,
}) => {
  const save = held();
  let patched = false;
  await page.route(`**/api/v1/intake/reports/${REPORT_DRAFT.id}`, async (route: Route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    patched = true;
    await save.gate;
    return route.fulfill({ json: REPORT_DRAFT });
  });
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=received`);
  await page.getByRole('button', { name: 'Save and continue' }).first().click();
  await expect.poll(() => patched).toBe(true);
  // While the save is on its way, the worker opens Contacts.
  await page.getByRole('tab', { name: 'Contacts' }).click();
  await expect(page.getByRole('tab', { name: 'Contacts' })).toHaveAttribute('aria-selected', 'true');
  save.release();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Contacts' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Persons involved' })).toHaveAttribute('aria-selected', 'false');
  await expect(page).toHaveURL(/step=contacts/);
  await expectAccessible(page);
});

test('intake: an uninterrupted save still continues to the next step', async ({ page }) => {
  await page.route(`**/api/v1/intake/reports/${REPORT_DRAFT.id}`, (route: Route) =>
    route.request().method() === 'PATCH' ? route.fulfill({ json: REPORT_DRAFT }) : route.fallback(),
  );
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=received`);
  await page.getByRole('button', { name: 'Save and continue' }).first().click();
  await expect(page.getByRole('tab', { name: 'Persons involved' })).toHaveAttribute('aria-selected', 'true');
});

test('payments: the month chosen last wins over the slower default-month load', async ({ page }) => {
  const first = held();
  const chosen = [{ ...VALIDATIONS[0]!, id: 'v-aug', childName: 'SYN August Child' }];
  const stale = [{ ...VALIDATIONS[0]!, id: 'v-now', childName: 'SYN Default Month Child' }];
  let loads = 0;
  await page.route('**/api/v1/finance/validations**', async (route: Route) => {
    const month = new URL(route.request().url()).searchParams.get('month');
    if (month === '2026-08') return route.fulfill({ json: chosen });
    loads += 1;
    await first.gate;
    return route.fulfill({ json: stale });
  });
  await page.goto('/app/finance');
  await expect.poll(() => loads).toBe(1);
  await page.locator('#month').fill('2026-08');
  await page.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(page.getByText('SYN August Child').first()).toBeVisible();
  first.release();
  // The default month's late answer is ignored.
  await page.waitForTimeout(300);
  await expect(page.getByText('SYN Default Month Child')).toHaveCount(0);
  await expect(page.getByText('SYN August Child').first()).toBeVisible();
  await expectAccessible(page);
});

test('court: Held on starts at the scheduled time of a past hearing', async ({ page }) => {
  const view = courtView(SERVICE_CASE_IN_CARE.id, true);
  const scheduledAt = '2026-10-30T15:00:00.000Z';
  const petitions = view.petitions.map((p) => ({
    ...p,
    hearings: p.hearings.map((h) => (h.status === 'scheduled' ? { ...h, scheduledAt } : h)),
  }));
  await page.route(`**/api/v1/court/cases/${SERVICE_CASE_IN_CARE.id}`, (route: Route) =>
    route.fulfill({ json: { ...view, petitions } }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Court', exact: true }).click();
  await courtTab(page, 'Hearing Details');
  await page
    .getByRole('button', { name: /^Update the adjudicatory hearing/ })
    .first()
    .click();
  const expected = await page.evaluate((at) => {
    const d = new Date(at);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }, scheduledAt);
  await expect(page.getByLabel('Held on')).toHaveValue(expected);
  await expectAccessible(page);
});
