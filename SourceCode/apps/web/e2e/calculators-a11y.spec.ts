import { expect, test } from '@playwright/test';
import { IVE_DEEMED_SUPERVISOR_VIEW, IVE_DEEMED_VIEW } from './fixtures-calculators';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** Increment 160: the deemed income and child-care calculators, zero WCAG 2.1 AA violations. */

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('the specialist records the removal home and calculates the deemed income', async ({ page }) => {
  await page.goto(`/app/eligibility/determinations/${IVE_DEEMED_VIEW.id}`);
  await expect(
    page.getByRole('heading', { name: 'Income summary: removal home, deemed income and assets' }),
  ).toBeVisible();
  await expect(page.getByRole('group', { name: 'Member 3: SYN stepparent' })).toBeVisible();
  await expect(page.getByLabel('Their dependents in the home, not in the unit')).toHaveValue('1');
  await expect(page.getByRole('table', { name: 'How the income was calculated' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Deemed to the assistance unit' })).toBeVisible();
  await page.getByRole('button', { name: 'Add a member' }).click();
  await expect(page.getByRole('group', { name: 'Member 4' })).toBeVisible();
  await page.getByRole('button', { name: 'Calculate', exact: true }).click();
  await expect(page.getByRole('heading', { name: /calculated, not saved/ })).toBeVisible();
  await expectAccessible(page);
});

test('the IV-E supervisor reads the deemed income trace without the editor', async ({ page }) => {
  await page.goto(`/app/eligibility/determinations/${IVE_DEEMED_SUPERVISOR_VIEW.id}`);
  await expect(page.getByRole('table', { name: 'How the income was calculated' })).toBeVisible();
  await expect(page.getByText('$873.00 of at most $808.45: over the limit')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save the household' })).toHaveCount(0);
  await expectAccessible(page);
});

test('a child-care provider expense is calculated from the child-care tables', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Provider expenses' }).click();
  const form = page.getByRole('group', { name: 'Request a provider expense' });
  await form.getByLabel('Placement').selectOption({ index: 1 });
  await form.getByLabel('Payment type').selectOption('child-care');
  await expect(form.getByLabel('Cost cap (dollars)')).toHaveCount(0);
  await form.getByLabel('From').fill('2026-09-01');
  await form.getByLabel('To').fill('2026-09-30');
  await form.getByLabel('Child-care provider type').selectOption('licensed-family');
  await form.getByLabel('Rate region').selectOption('syn-statewide');
  await form.getByLabel('How many units in these dates').fill('10');
  await form.getByRole('button', { name: 'Calculate the child care' }).click();
  await expect(form.locator('strong', { hasText: 'Authorised amount: $300.00' })).toBeVisible();
  await expect(form.getByRole('button', { name: 'Send for approval' })).toBeEnabled();
  await expectAccessible(page);
});
