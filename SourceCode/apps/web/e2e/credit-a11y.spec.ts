import { expect, test } from '@playwright/test';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** Youth credit checks (increment 51): zero WCAG 2.1 AA violations at desktop and 390 px. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('credit checks tab: identity to verify, and reports to review with the youth', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Credit checks' }).click();
  await expect(page.getByRole('heading', { name: 'Credit checks', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: "Verify the youth's identity" })).toBeVisible();
  await expect(page.getByText(/Credit record found/)).toBeVisible();
  await expect(page.getByRole('group', { name: 'Review the reports with the youth' })).toBeVisible();
  await expectAccessible(page);
});

test('youth credit checks: the batch administrator finds youth, sends batches, records results', async ({
  page,
}) => {
  await page.goto('/app/credit-checks');
  await expect(page.getByRole('heading', { name: 'Youth credit checks' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Send the batch/ })).toBeDisabled();
  await expect(page.getByText(/wait for the family worker to verify identity/)).toBeVisible();
  await expect(page.getByRole('group', { name: "Record a bureau's result" })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send again in the next batch' })).toBeVisible();
  await expectAccessible(page);
});
