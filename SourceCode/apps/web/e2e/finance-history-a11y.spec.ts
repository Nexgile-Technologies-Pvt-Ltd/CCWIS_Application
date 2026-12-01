import { expect, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { HISTORY_CLIENT } from './fixtures-history';
import { ACCOUNT_PROVIDER } from './fixtures-receivable-accounts';
import { mockApi } from './mock-api';

/**
 * Increment 187 (FD 14 images 2, 12, 18, 23; S1 r132, r143): zero WCAG 2.1 AA violations at desktop
 * and 390 px.
 */

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('foster care rates: the rate rows and the View Foster Care Rate window', async ({ page }) => {
  await page.goto('/app/finance/rates');
  const rates = page.getByRole('table', { name: 'Foster care rates' });
  await expect(rates.getByRole('cell', { name: 'Room & Board/Clothing' }).first()).toBeVisible();
  await expect(rates.getByRole('cell', { name: 'Expired' })).toBeVisible();
  await expectAccessible(page);
  await rates.getByRole('button', { name: /View the rate foster-family-relative-6-12-fy26/ }).click();
  const dialog = page.getByRole('dialog', { name: 'View foster care rate' });
  await expect(dialog.getByText('$820.80')).toBeVisible();
  await expect(dialog.getByText('$27.00')).toBeVisible();
  await expect(dialog.getByText('$150.00')).toBeVisible();
  await expectAccessible(page);
});

test('client payment details: header, case workers, payment history and funding allocation', async ({
  page,
}) => {
  await page.goto(`/app/finance/clients/${HISTORY_CLIENT}`);
  await expect(page.getByRole('heading', { name: 'Client payment details' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Case workers' })).toContainText('SYN Case Worker');
  const history = page.getByRole('table', { name: 'Payment history' });
  await expect(history.getByRole('cell', { name: 'Ancillary / Flex Fund' })).toBeVisible();
  await expect(page.getByText('1 payment(s) not shown (restricted or sealed case).')).toBeVisible();
  await expect(page.getByRole('button', { name: /Download/ })).toBeEnabled();
  const allocation = page.getByRole('table', { name: 'Funding source allocation' });
  await expect(allocation.getByRole('cell', { name: 'PD-26-00001' })).toBeVisible();
  await expect(allocation.getByRole('cell', { name: '$400.00' }).first()).toBeVisible();
  await expectAccessible(page);
});

test('provider payment history: the summary per Payment ID and the detail', async ({ page }) => {
  await page.goto(`/app/finance/providers/${ACCOUNT_PROVIDER}/payments`);
  await expect(page.getByRole('table', { name: 'Payments by Payment ID' })).toContainText('PMT-26-00001');
  await expect(page.getByRole('table', { name: 'Provider payments' })).toContainText('$800.00');
  await expectAccessible(page);
});

test('a provider account: provider information, the payment history button and the Documents tab', async ({
  page,
}) => {
  await page.goto(`/app/finance/receivables/providers/${ACCOUNT_PROVIDER}`);
  await expect(page.getByRole('heading', { name: 'Provider information' })).toBeVisible();
  await expect(page.getByText('•••-••-0060')).toBeVisible();
  await expect(page.getByText('Placement, Community (Non-Paid Service)')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Provider payment history' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Documents' }).click();
  await expect(page.getByRole('heading', { name: 'Documents of SYN Kinship Home Aspen' })).toBeVisible();
  await expectAccessible(page);
});

test('receivables: tax id and mail code on the search, Reason and Notes on a new receivable', async ({
  page,
}) => {
  await page.goto('/app/finance/receivables');
  await page.getByRole('button', { name: 'Go' }).click();
  const providers = page.getByRole('table', { name: 'Providers with receivables' });
  await expect(providers.getByRole('cell', { name: '•••-••-0060' })).toBeVisible();
  const form = page.getByRole('group', { name: 'New receivable' });
  await expect(form.getByLabel('Receivable type')).toBeVisible();
  await expect(form.getByLabel('Reason (required)')).toBeVisible();
  await expect(form.getByLabel('Notes (optional)')).toBeVisible();
  await expectAccessible(page);
});

test('vendors: the provider category, several allowed', async ({ page }) => {
  await page.goto('/app/finance/vendors');
  await expect(
    page.getByRole('group', { name: 'Register a vendor' }).getByText('Provider category'),
  ).toBeVisible();
  const cats = page.getByRole('group', { name: 'Provider category of SYN Learning Center, LLC' });
  await expect(cats.getByLabel('Vendor (Paid Service)')).toBeChecked();
  await expect(cats.getByLabel('Community (Non-Paid Service)')).not.toBeChecked();
  await expectAccessible(page);
});
