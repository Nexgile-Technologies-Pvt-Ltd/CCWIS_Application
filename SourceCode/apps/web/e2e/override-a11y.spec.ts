import { expect, test } from '@playwright/test';
import { CASE_COMPLETED, CASE_OVERDUE, REPORT_SCREENED_OUT } from './fixtures-override';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** Increment 100 (CJAMS FD 01): the Navigate to Narrative override and the overdue reason pop-up. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('Navigate to narrative: correct the narrative and screen in directly', async ({ page }) => {
  await page.goto(`/app/intake/reports/${REPORT_SCREENED_OUT.id}`);
  await expect(page.getByRole('heading', { name: 'Override the decision' })).toBeVisible();
  await expect(page.getByLabel('Narrative', { exact: true })).toHaveValue(/SYN narrative/);
  await expect(page.getByRole('button', { name: 'Save the corrected narrative' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Screen in and open the case' })).toBeDisabled();
  await page.getByRole('textbox', { name: /Reason for screening in/ }).fill('SYN: the family was located.');
  await expect(page.getByRole('button', { name: 'Screen in and open the case' })).toBeEnabled();
  await expectAccessible(page);
});

test('the overdue reason pop-up opens on the case and can be skipped', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE_OVERDUE.id}`);
  const dialog = page.getByRole('dialog', { name: 'Overdue reason' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel(/Reason/)).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('You can skip this 2 more time(s).')).toBeVisible();
});

test('finding notices on a completed case (increment 101)', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE_COMPLETED.id}`);
  await expect(page.getByRole('heading', { name: 'Finding notices' })).toBeVisible();
  await expect(page.getByText(/to SYN Parentcase · appeal by/)).toBeVisible();
  await expect(page.getByText(/sent .* by First-class mail/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record as sent to SYN Parentcase' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Prepare the notices' })).toBeVisible();
  await expectAccessible(page);
});
