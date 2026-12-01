import { expect, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { ACCOUNT_PROVIDER } from './fixtures-receivable-accounts';
import { mockApi } from './mock-api';

/** Increment 169 (S1 Fin016–Fin022, FD 14 images 2, 5, 9, 14, 16): zero WCAG 2.1 AA violations. */

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('receivables: the provider search, the original payment, collection status and receipt fields', async ({
  page,
}) => {
  await page.goto('/app/finance/receivables');
  await page.getByRole('button', { name: 'Go' }).click();
  const providers = page.getByRole('table', { name: 'Providers with receivables' });
  await expect(providers.getByRole('link', { name: 'SYN-PRV-0060' })).toBeVisible();
  await expect(providers.getByRole('cell', { name: '$35.00' })).toBeVisible();
  const form = page.getByRole('group', { name: 'New receivable' });
  await form.getByLabel('Provider').selectOption({ label: 'SYN Kinship Home Aspen' });
  await expect(form.getByLabel('Original payment').locator('option')).toHaveCount(2);
  await expect(form.getByLabel('Collection status')).toBeVisible();
  const receipt = page.getByRole('group', { name: 'Record a receipt' });
  await expect(receipt.getByLabel('Payment type')).toHaveValue('ancillary-payment');
  await expect(receipt.getByLabel('Notes (optional)')).toBeVisible();
  await expectAccessible(page);
});

test('a provider account: summary, overpayments with details, collection history and payment plan', async ({
  page,
}) => {
  await page.goto(`/app/finance/receivables/providers/${ACCOUNT_PROVIDER}`);
  await expect(
    page.getByRole('heading', { name: 'Accounts receivable · SYN Kinship Home Aspen' }),
  ).toBeVisible();
  await expect(page.getByRole('table', { name: 'Receivables by receivable type' })).toContainText(
    'Ancillary Payment',
  );
  await expectAccessible(page);

  await page.getByRole('tab', { name: 'Provider overpayments' }).click();
  const list = page.getByRole('table', { name: 'Provider overpayments' });
  await expect(list.getByRole('cell', { name: 'Notice 1 Sent' })).toBeVisible();
  await expect(list.getByRole('cell', { name: 'Outstanding' })).toBeVisible();
  await expect(list.getByRole('cell', { name: '31', exact: true })).toBeVisible();
  await list.getByRole('button', { name: 'Details of AR-26-00001' }).click();
  await expect(page.getByRole('table', { name: 'Write-off history' })).toContainText('SYN Fiscal Supervisor');
  await expect(page.getByRole('group', { name: 'Collection status' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Overpayment notice 1' })).toContainText(
    '(for the current collection status)',
  );
  await page.getByRole('button', { name: 'Fiscal audit trail' }).click();
  await expect(page.getByRole('table', { name: 'Fiscal audit trail' })).toContainText('notice-1-sent');
  await expectAccessible(page);

  await page.getByRole('tab', { name: 'Overpayments collection history' }).click();
  // FIN-AR-15 (S1 r161, r177): one row per overpayment; View receipts lists its receipts and offsets.
  const history = page.getByRole('table', { name: 'Overpayments collection history' });
  await expect(history.getByRole('cell', { name: 'SYN0A1B2' })).toBeVisible();
  await expect(history.getByRole('cell', { name: '$10.00' })).toBeVisible();
  await history.getByRole('button', { name: 'View receipts of AR-26-00001' }).click();
  await expect(page.getByRole('table', { name: /Offset and receipt payments/ })).toContainText('SYN-CHK-1');
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Payment plan' }).click();
  await expect(page.getByRole('table', { name: 'Payment plans' })).toContainText('$10.00');
  const plan = page.getByRole('group', { name: 'Payment plan details' });
  await plan.getByLabel('Percentage').check();
  await expect(plan.getByLabel('Percentage', { exact: true }).last()).toBeVisible();
  await expectAccessible(page);
});
