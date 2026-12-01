import { expect, test } from '@playwright/test';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 179 (MIFPA court records): the ICWA tab's compliance summary, active efforts, placement
 * preferences, expert witnesses, voluntary consent, emergency proceedings and transfer reviews; zero
 * WCAG 2.1 AA violations.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('the ICWA tab shows the MIFPA court records with their forms', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'ICWA' }).click();
  await expect(page.getByRole('heading', { name: 'ICWA and MIFPA compliance summary' })).toBeVisible();
  await expect(page.getByText('Emergency hearing (72 hours)', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('1 overdue')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Active efforts' })).toBeVisible();
  await expect(page.getByText(/No effort yet for: \(10\) Visits/)).toBeVisible();
  await expect(page.getByRole('group', { name: 'Active efforts determination' })).toBeVisible();
  // ICWA-16: the period cannot be completed before its determination.
  const complete = page.getByRole('button', { name: 'Mark the period complete' });
  await expect(complete).toBeDisabled();
  await expect(complete).toHaveAccessibleDescription(/Record the determination first/);
  await expect(page.getByRole('group', { name: 'Record an active effort' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Placement preferences' })).toBeVisible();
  await expect(page.getByRole('article', { name: /Outside the preferences Deviation/ })).toBeVisible();
  await expect(page.getByLabel('Court found good cause on')).toBeVisible();
  await expect(
    page.getByRole('group', { name: 'Record the preference applied to a placement' }),
  ).toBeVisible();
  await expect(page.getByText(/Testimony due/)).toBeVisible();
  await expect(page.getByRole('group', { name: 'Add a qualified expert witness' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Record a voluntary consent' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Emergency proceedings and transfer reviews' }),
  ).toBeVisible();
  await expect(page.getByRole('group', { name: /Extend past/ })).toBeVisible();
  await expect(page.getByLabel('Review held on')).toBeVisible();
  await expectAccessible(page);
  // A non-tribal expert needs the diligent efforts to find one the tribe designates.
  await page.getByLabel('Qualification').selectOption('rule-702');
  await expect(page.getByLabel(/Diligent efforts to find an expert/)).toBeVisible();
  await page.getByLabel('Explained in').selectOption('interpreted');
  await expect(page.getByLabel('Interpreted into')).toBeVisible();
  await expectAccessible(page);
});
