import { expect, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { mockApi } from './mock-api';

/** Increment 166: the interface monitor: zero WCAG 2.1 AA violations. Synthetic data. */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('interfaces: the adapters with their health, the configuration and the field mapping', async ({
  page,
}) => {
  await page.goto('/app/admin');
  await page.getByRole('link', { name: 'Interfaces' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Interfaces' })).toBeVisible();
  await expect(page.getByRole('cell', { name: /1 done, 0 waiting, 0 retrying, 1 failed/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Configure AFCARS transmission receipt' })).toBeVisible();
  await page.getByRole('button', { name: 'Configure AFCARS file delivery' }).click();
  await expect(page.getByRole('heading', { name: 'Configuration: AFCARS file delivery' })).toBeVisible();
  await expect(page.getByLabel('Endpoint name')).toHaveValue('syn-drop');
  await expect(page.getByLabel('Folder under the endpoint (optional)')).toHaveValue('afcars');
  await expect(page.getByRole('cell', { name: 'fileId' }).first()).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save the configuration' }).click();
  await expect(page.getByText('The configuration of AFCARS file delivery was saved.')).toBeVisible();
});

test('the exchange log: filters, and replaying a dead letter with a reason', async ({ page }) => {
  await page.goto('/app/admin/interfaces');
  await expect(page.getByRole('heading', { name: 'Exchange log' })).toBeVisible();
  await expect(page.getByLabel('Status', { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'AFCARS_OOH_27_202609.xml' })).toBeVisible();
  await page
    .getByRole('button', { name: /^Replay the AFCARS file delivery message/ })
    .first()
    .click();
  await expect(
    page.getByText('Reason it failed: Failed 5 attempts; last: Error: synthetic folder unavailable'),
  ).toBeVisible();
  const replay = page.getByRole('button', { name: 'Replay the message' });
  await expect(replay).toBeDisabled();
  await page.getByLabel('Why it can be sent again now').fill('SYN folder restored');
  await expectAccessible(page);
  await replay.click();
  await expect(page.getByText('The message was queued again.')).toBeVisible();
});
