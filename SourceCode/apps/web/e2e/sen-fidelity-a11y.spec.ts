import { expect, test } from '@playwright/test';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { PERSON_PROFILE } from './fixtures-person';
import { SAFE_CARE_PLAN_V2, SEN_CASE } from './fixtures-sen';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';
import { openSection } from './sections';

/**
 * Increment 173 (CJAMS SEN document; regression suite "Risk of Harm" TC_001 r11, r31): the person's
 * SEN flag (under 65 days, with the substance class) and the case-open alert. Zero WCAG 2.1 AA
 * violations at desktop and 390 px.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('SEN only under 65 days old, with the substance class', async ({ page }) => {
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await page.getByRole('button', { name: 'Change the profile' }).click();
  // Unified pass (U-EXPAND): Checks is a supplementary section that starts closed; open it first.
  await openSection(page, 'Checks');
  const sen = page.getByLabel('Substance exposed newborn');
  // A child born in 2024 is too old to be flagged.
  await expect(sen).toBeDisabled();
  const daysOld = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel(/^Date of birth/).fill(daysOld(70));
  await expect(sen).toBeDisabled();
  await page.getByLabel(/^Date of birth/).fill(daysOld(20));
  await expect(sen).toBeEnabled();
  await sen.check();
  await page.getByLabel('Substance class (required)').selectOption('syn-substance-class-a');
  await expectAccessible(page);
});

test('opening a case with an Active SEN child shows the alert until "Do not notify me again"', async ({
  page,
}) => {
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_OPEN.id}`, (route) =>
    route.fulfill({
      json: { ...SERVICE_CASE_OPEN, senMembers: [{ personId: 'syn-person-sen', name: 'SYN Newborn' }] },
    }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await expect(
    page.getByText('SYN Newborn is added as an Active Substance Exposed Newborn client in this case.'),
  ).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Do not notify me again' }).click();
  await expect(page.getByText(/is added as an Active Substance Exposed Newborn/)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText(/is added as an Active Substance Exposed Newborn/)).toHaveCount(0);
});

test('increment 174: the CJAMS Plan of Safe Care: Section I from the case, the supervisor chosen', async ({
  page,
}) => {
  await page.route(`**/api/v1/casework/cases/${SEN_CASE.id}/safe-care-plans`, (route) =>
    route.fulfill({ json: [SAFE_CARE_PLAN_V2] }),
  );
  await page.goto(`/app/casework/cases/${SEN_CASE.id}`);
  await page.getByRole('tab', { name: 'Plan of Safe Care' }).click();
  await expect(page.getByRole('heading', { name: 'Plan of Safe Care (POSC)' })).toBeVisible();
  await expect(page.getByLabel("Local agency worker's name")).toHaveValue('SYN Case Worker');
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-11-01');
  await expect(page.getByLabel(/Newborn full name/).first()).toHaveValue('SYN Newborn');
  // A plan on workflow v2 has no PADS inside it (the PADS is an assessment on the case).
  await expect(page.getByLabel('Screening result')).toHaveCount(0);
  await expect(page.getByLabel('Send for approval to')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
  await expectAccessible(page);
});
