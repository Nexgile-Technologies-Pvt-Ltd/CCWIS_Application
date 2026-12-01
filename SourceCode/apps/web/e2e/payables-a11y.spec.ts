import { expect, test } from '@playwright/test';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi, SESSION } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 186 (accounts payable detail; S1 Fin012-Fin015, FD 14 images 6, 8, 11, 15): zero WCAG 2.1
 * AA violations at desktop and 390 px.
 */

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('maintenance payments: the search, the payee, Payment ID with gross, offset and net', async ({
  page,
}) => {
  await page.goto('/app/finance/maintenance');
  const search = page.getByRole('search', { name: 'Maintenance payments' });
  await expect(search.getByLabel('Provider ID')).toBeVisible();
  await expect(search.getByLabel('Client ID')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'SYN-PRV-01 · SYN Kinship Home Aspen' })).toBeVisible();
  await expect(page.getByText('•••-••-0072')).toBeVisible();
  const payments = page.getByRole('table', { name: 'Payments to SYN Kinship Home Aspen' });
  await expect(payments.getByRole('cell', { name: 'Maintenance', exact: true })).toBeVisible();
  await expect(payments.getByRole('cell', { name: '$810.00' })).toBeVisible();
  await expect(payments.getByRole('cell', { name: '$10.00' })).toBeVisible();
  await expect(payments.getByRole('cell', { name: '$800.00' })).toBeVisible();
  await expect(payments.getByRole('cell', { name: 'Returned', exact: true })).toBeVisible();
  // S1 r94: Interfaced is set by the accounting interface, not offered here.
  await expect(payments.getByLabel('Check status of payment PMT-26-00001').locator('option')).toHaveText([
    'Select',
    'Cancelled',
    'Remailed',
    'Returned',
  ]);
  await expectAccessible(page);
});

test('maintenance payments: the View Payment window and its Payment Statement', async ({ page }) => {
  await page.goto('/app/finance/maintenance');
  await page.getByRole('button', { name: 'PMT-26-00001', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'View payment PMT-26-00001' });
  await expect(dialog.getByRole('tab', { name: 'Maintenance/Subsidy Payment' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(dialog.getByText('SYN 1 Main St, Demo County')).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('tab', { name: 'Payment Statement' }).click();
  await expect(dialog.getByRole('cell', { name: 'PD-26-00001' })).toBeVisible();
  await expect(dialog.getByRole('cell', { name: 'SYN Rowan Fieldstone' })).toBeVisible();
  await expectAccessible(page);
});

test('ancillary payments: the search, adjustment payments with Manual, decided on the row', async ({
  page,
}) => {
  // The finance supervisor decides on the row (finance.payment.approve).
  await page.route('**/api/v1/platform/session', (route) =>
    route.fulfill({
      json: { ...SESSION, permissions: { ...SESSION.permissions, 'finance.payment.approve': 'use' } },
    }),
  );
  await page.goto('/app/finance/ancillary');
  const search = page.getByRole('search', { name: 'Ancillary payments' });
  for (const label of ['Payment ID', 'FEIN/Tax ID', 'Vendor ID', 'Vendor name', 'Client ID', 'Client name'])
    await expect(search.getByLabel(label)).toBeVisible();
  await expect(page.getByText('1 paid payment · page 1 of 1')).toBeVisible();
  const grid = page.getByRole('table', { name: 'Adjustments for SYN Kinship Home Aspen' });
  await expect(grid.getByRole('cell', { name: 'PMT-26-00003' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Yes' }).first()).toBeVisible();
  const decide = page.getByRole('group', { name: 'Decide the supplement of $10.00' });
  await expect(decide.getByRole('button', { name: 'Approve' })).toBeEnabled();
  await expect(decide.getByRole('button', { name: 'Deny' })).toBeDisabled();
  const form = page.getByRole('group', { name: 'Enter an adjustment' });
  await expect(form.getByLabel('Service/Structure')).toHaveValue('clothing');
  await form.getByLabel('1099 reportable').check();
  await expect(form.getByLabel('1099 type')).toBeVisible();
  await expectAccessible(page);
});

test('purchase payments: Payment ID, cost not to exceed and actual cost, the Payment Information window', async ({
  page,
}) => {
  await page.goto('/app/finance/purchases');
  await expect(page.getByRole('search', { name: 'Purchase payments' }).getByLabel('Vendor ID')).toBeVisible();
  const grid = page.getByRole('table', { name: 'Invoices for PA-26-00002' });
  await expect(grid.getByRole('cell', { name: 'PMT-26-00004' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Ancillary / Flex Fund' }).first()).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Remailed' })).toBeVisible();
  await expect(page.getByText('Documents of payment PMT-26-00004')).toBeVisible();
  await page.getByRole('button', { name: 'Payment information PMT-26-00004' }).click();
  const dialog = page.getByRole('dialog', { name: 'Payment information PMT-26-00004' });
  await expect(dialog.getByRole('link', { name: /Purchase authorization view/ })).toBeVisible();
  await expect(dialog.getByText('SYN-V-0072')).toBeVisible();
  await expectAccessible(page);
});

test('a purchase names the service log entry it pays for (FIN-PA-1)', async ({ page }) => {
  await page.goto(`/app/finance/cases/${SERVICE_CASE_IN_CARE.id}`);
  await expect(page.getByText('SYN: tutoring (').first()).toBeVisible();
  const request = page.getByRole('group', { name: 'Add new purchase authorization' });
  await expect(request.getByLabel('Service log entry (Service ID)').locator('option')).toHaveCount(2);
  await expectAccessible(page);
});

test('vendors: the payee 1099 defaults (FIN-VEN-9)', async ({ page }) => {
  await page.goto('/app/finance/vendors');
  const form = page.getByRole('group', { name: '1099 defaults of SYN Learning Center, LLC' });
  await form.getByLabel('1099 reportable').check();
  await expect(form.getByLabel('1099 type')).toBeVisible();
  await expect(form.getByRole('button', { name: /Save the 1099 defaults/ })).toBeDisabled();
  await expectAccessible(page);
});
