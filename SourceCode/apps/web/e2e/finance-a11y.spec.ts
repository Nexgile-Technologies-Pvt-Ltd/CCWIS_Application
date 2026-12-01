import { expect, test } from '@playwright/test';
import { PAYMENT_RUN, SUBSIDY_RUN_SEP } from './fixtures-finance';
import { ANCILLARY_RUN, VENDOR_RUN } from './fixtures-purchases';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** Payments (increment 14): zero WCAG 2.1 AA violations at desktop and 390 px. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('payments: validations with exceptions and the runs', async ({ page }) => {
  await page.goto('/app/finance');
  await expect(page.getByText('No board rate for this setting', { exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: '2026-09' }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Subsidy (guardianship and adoption)' })).toBeVisible();
  // Increment 285 (ADR-014): the assistance run is retired.
  await expect(page.getByRole('button', { name: 'Create the assistance run' })).toHaveCount(0);
  await expectAccessible(page);
});

test('a payment run shows its payments and funding', async ({ page }) => {
  await page.goto(`/app/finance/runs/${PAYMENT_RUN.id}`);
  await expect(page.getByRole('cell', { name: 'SYN Kinship Home Aspen' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send to the fiscal supervisor' })).toBeVisible();
  await expectAccessible(page);
});

test('a subsidy run shows its payments by payee', async ({ page }) => {
  await page.goto(`/app/finance/runs/${SUBSIDY_RUN_SEP.id}`);
  await expect(page.getByRole('heading', { name: 'Subsidy payments' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'SYN Relative Birch' })).toBeVisible();
  // Increment 141: the header counts two; one of a restricted case is not shown.
  await expect(page.getByText('1 payment not shown (restricted or sealed case).')).toBeVisible();
  await expectAccessible(page);
});

test('purchase payments: what is left on an authorization, its invoices and the invoice form', async ({
  page,
}) => {
  await page.goto('/app/finance/purchases');
  await expect(page.getByRole('heading', { name: 'PA-26-00002 · SYN Family Services Co' })).toBeVisible();
  await expect(page.getByText('$1,300.00')).toBeVisible();
  await expect(page.getByText('SYN: the invoice does not match the authorization.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Enter an invoice' })).toBeVisible();
  // Increment 72: only active vendors are offered.
  await expect(page.getByLabel('Vendor paid').locator('option')).toHaveText([
    'Choose an active vendor…',
    'SYN Family Services Co (SYN-V-0072)',
  ]);
  await expect(page.getByRole('button', { name: 'Send to the fiscal supervisor' })).toBeDisabled();
  // Increment 168 (FD 14 image 8): Payment Method, Store Receipt ID, 1099 Reportable and Type.
  await expect(page.getByLabel('Payment method').locator('option')).toHaveText([
    'Choose…',
    'Check',
    'Corporate Card',
    'Manual Check',
  ]);
  await page.getByLabel('1099 reportable').check();
  await expect(page.getByLabel('1099 type')).toBeVisible();
  await expectAccessible(page);
});

test('a vendor run lists the approved invoices with their authorizations', async ({ page }) => {
  await page.goto(`/app/finance/runs/${VENDOR_RUN.id}`);
  await expect(page.getByRole('heading', { name: 'Vendor payments' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'SYN-INV-1' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'PA-26-00002' })).toBeVisible();
  await expectAccessible(page);
});

test('an ancillary run lists the approved provider expenses', async ({ page }) => {
  await page.goto(`/app/finance/runs/${ANCILLARY_RUN.id}`);
  await expect(page.getByRole('heading', { name: 'Ancillary payments' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Clothing allowance' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Recovery $20.00' })).toBeVisible();
  await expectAccessible(page);
});

test('ancillary payments: what the provider nets after a recovery, and the adjustment form', async ({
  page,
}) => {
  await page.goto('/app/finance/ancillary');
  await expect(
    page.getByRole('heading', { name: 'SYN Kinship Home Aspen · Clothing allowance' }),
  ).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Recovery $50.00' })).toBeVisible();
  await expect(page.getByText('$100.00')).toBeVisible();
  const form = page.getByRole('group', { name: 'Enter an adjustment' });
  await expect(form).toBeVisible();
  // Increment 168 (S1 Fin014, FD 14 image 11): the CJAMS reasons, the service dates and the supervisor.
  await expect(form.getByLabel('Reason').locator('option')).toHaveText([
    'Choose…',
    'Change in Dates',
    'Error Correction',
  ]);
  await expect(form.getByLabel('Service end date')).toHaveValue('2026-09-30');
  await expect(form.getByLabel('Send to (finance supervisor)').locator('option')).toHaveText([
    'Choose…',
    'SYN Fiscal Supervisor · SYN Fiscal Team',
  ]);
  await expectAccessible(page);
});

test('finance staff open a case’s provider expenses and purchases from an approval item (Q47-2)', async ({
  page,
}) => {
  await page.route('**/api/v1/finance/purchase-authorizations/*/next-approvers', (route) =>
    route.fulfill({ json: { level: 'payment', approvers: [] } }),
  );
  await page.goto(`/app/finance/cases/${SERVICE_CASE_IN_CARE.id}`);
  await expect(page.getByRole('heading', { name: /: finance records$/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Provider expenses', exact: true })).toBeVisible();
  await expect(page.getByText('Finance review: waiting')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Request a provider expense' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Purchases', exact: true })).toBeVisible();
  // Increment 168 (FD 14 images 1 and 8): the approval history, the funding approval with the
  // fiscal category code, Print purchase authorization, and the vendor from the register.
  // Increment 238: the funding approval is the level's decision (Send for payment approval).
  await expect(page.getByRole('table', { name: 'Approval history' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'SYN Director' }).first()).toBeVisible();
  const funding = page.getByRole('group', { name: 'Decision: Funding approval' });
  await expect(funding.getByLabel('Fiscal category code')).toBeVisible();
  await funding.getByLabel('Fiscal category code').selectOption('syn-1001');
  await expect(funding.getByRole('button', { name: 'Send for payment approval' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Print purchase authorization' }).first()).toBeVisible();
  const request = page.getByRole('group', { name: 'Add new purchase authorization' });
  await request.getByLabel('Vendor Name').selectOption({ label: 'SYN Family Services Co' });
  await expect(request.getByText('Payee address: SYN 1 Main St, Demo County')).toBeVisible();
  await expect(request.getByLabel('Justification')).toBeVisible();
  await expectAccessible(page);
});

test('the fiscal supervisor sees the funding approval confirmed on the finance case page (increments 168, 238)', async ({
  page,
}) => {
  await page.route('**/api/v1/finance/purchase-authorizations/*/next-approvers', (route) =>
    route.fulfill({ json: { level: 'payment', approvers: [] } }),
  );
  await page.route('**/api/v1/finance/purchase-authorizations/*/decision', (route) =>
    route.fulfill({ status: 201, json: { statusLabel: 'Forwarded to payment approval' } }),
  );
  await page.goto(`/app/finance/cases/${SERVICE_CASE_IN_CARE.id}`);
  const funding = page.getByRole('group', { name: 'Decision: Funding approval' });
  await funding.getByLabel('Fiscal category code').selectOption('syn-1001');
  await funding.getByRole('button', { name: 'Send for payment approval' }).click();
  await page
    .getByRole('dialog', { name: 'Please confirm decision : Approved' })
    .getByRole('button', { name: 'Confirm' })
    .click();
  await expect(page.getByText('Decision recorded: Forwarded to payment approval.').first()).toBeVisible();
  await expectAccessible(page);
});

test('maintenance payments: an approved board payment, its recovery and the adjustment form (Q48-2)', async ({
  page,
}) => {
  await page.goto('/app/finance/maintenance');
  await expect(page.getByRole('heading', { name: 'Maintenance payments' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'SYN Kinship Home Aspen · SYN Rowan Fieldstone' }),
  ).toBeVisible();
  await expect(page.getByText('Recovery $27.00')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Enter an adjustment' })).toBeVisible();
  await expectAccessible(page);
});

test('receivables: a receivable with its receipt, the receipt form and a new receivable (Q48-1)', async ({
  page,
}) => {
  await page.goto('/app/finance/receivables');
  await expect(page.getByRole('heading', { name: 'AR-26-00001 · SYN Kinship Home Aspen' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'SYN-CHK-1' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Record a receipt' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'New receivable' })).toBeVisible();
  // Increment 73 (Q60-1): the write-off, the write-off form and the receipt reversal.
  await expect(
    page.getByRole('cell', { name: 'Write-off · Costs more to collect than is owed' }),
  ).toBeVisible();
  await expect(page.getByRole('group', { name: 'Write off' })).toBeVisible();
  // Increment 168 (S1 Fin021): the reversal's amount, coded reason and finance supervisor.
  const reversal = page.getByRole('group', { name: 'Reverse a receipt' });
  await expect(reversal.getByLabel('Reason for reversal').locator('option')).toHaveText([
    'Choose…',
    'Data Entry Error',
    'NSF Notice',
  ]);
  await expect(reversal.getByLabel('Amount to reverse (dollars)')).toBeVisible();
  await expect(reversal.getByLabel('Send to (finance supervisor)')).toBeVisible();
  await expectAccessible(page);
});

test('vendors: a vendor waiting for its number, the masked tax id and the register form (increment 71)', async ({
  page,
}) => {
  await page.goto('/app/finance/vendors');
  await expect(page.getByRole('heading', { name: 'SYN Learning Center, LLC' })).toBeVisible();
  await expect(page.getByText(/•••-••-0001/)).toBeVisible();
  await expect(page.getByLabel('Statewide vendor number')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Register a vendor' })).toBeVisible();
  // Increment 77 (D-4): a vendor linked to its placement provider.
  await expect(page.getByLabel('Placement provider it pays (optional)')).toBeVisible();
  await expect(page.locator('dd', { hasText: 'SYN Kinship Home Aspen' })).toBeVisible();
  await expectAccessible(page);
});
