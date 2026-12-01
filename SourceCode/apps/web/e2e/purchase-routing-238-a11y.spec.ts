import { expect, type Page, test } from '@playwright/test';
import {
  FUNDING_WAITING,
  NEXT_FUNDING,
  NEXT_PAYMENT,
  PA_INBOX_ROW,
  PAYMENT_WAITING,
  PURCHASES_238,
} from './fixtures-purchases-238';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 238 (OOH-42..44, part B13): the purchase authorization grid and request form with SAVE
 * and the upload note, Send for approval ("Forwarded to case supervisor"), the supervisor's decision
 * with Route Funding Approval (FISCAL WORKERS / SUPERVISORS), the finance Funding approval and
 * Payment approval sub-tabs with their redirect step, "Please confirm decision : Approved", and the
 * B13 columns on the inbox's finance tab. Zero WCAG 2.1 AA violations. Synthetic data only.
 */
const posted: Record<string, unknown>[] = [];

async function routes(page: Page): Promise<void> {
  await mockApi(page);
  posted.length = 0;
  await page.route(`**/api/v1/finance/cases/${SERVICE_CASE_IN_CARE.id}/purchase-authorizations`, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 201,
          json: { statusLabel: 'Saved, not sent', authorizationNumber: 'PA-26-02385' },
        })
      : route.fulfill({ json: PURCHASES_238 }),
  );
  await page.route('**/api/v1/finance/purchase-authorizations/*/next-approvers', (route) =>
    route.fulfill({
      json: route.request().url().includes('238p04')
        ? { level: null, approvers: [] }
        : route.request().url().includes('238p03')
          ? NEXT_PAYMENT
          : NEXT_FUNDING,
    }),
  );
  await page.route('**/api/v1/finance/purchase-authorizations/*/transitions/submit', (route) =>
    route.fulfill({
      status: 201,
      json: { status: 'submitted', statusLabel: 'Forwarded to case supervisor' },
    }),
  );
  await page.route('**/api/v1/finance/purchase-authorizations/*/decision', (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    posted.push(body);
    const statusLabel = body['paymentMethod']
      ? 'Approved'
      : body['fiscalCategory']
        ? 'Forwarded to payment approval'
        : 'Forwarded to funding approval';
    return route.fulfill({ status: 201, json: { statusLabel } });
  });
  await page.route('**/api/v1/finance/purchase-approvals?stage=*', (route) =>
    route.fulfill({ json: route.request().url().endsWith('payment') ? PAYMENT_WAITING : FUNDING_WAITING }),
  );
}

test.beforeEach(async ({ page }) => {
  await routes(page);
});

test('B13 grid and request form: SAVE with the upload note, then Send for approval', async ({ page }) => {
  await page.goto(`/app/finance/cases/${SERVICE_CASE_IN_CARE.id}`);
  const grid = page.getByRole('table', { name: 'Purchase authorizations' });
  for (const name of [
    'Authorization ID',
    'Fiscal category code',
    'Service type',
    'Start date',
    'End date',
    'Cost not to exceed',
    'Actual amount',
    'Status',
    'Report',
  ])
    await expect(grid.getByRole('columnheader', { name })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Saved, not sent' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Forwarded to case supervisor' })).toBeVisible();

  const form = page.getByRole('group', { name: 'Add new purchase authorization' });
  await expect(form.getByLabel('Note to the case supervisor')).toHaveValue(
    'Please review this purchase authorization for the service in the case plan.',
  );
  await expect(
    form.getByText("Please click 'SAVE' to save the purchase authorization before uploading a document"),
  ).toBeVisible();
  await expect(form.getByRole('button', { name: 'SAVE' })).toBeDisabled();
  await form.getByLabel('Vendor Name').selectOption({ label: 'SYN Family Services Co' });
  await expect(form.getByText('SYN-V-0072')).toBeVisible();
  await form.getByLabel(/^Fiscal Category Code/).selectOption('syn-1001');
  await form.getByLabel('Service type or item').fill('SYN: day care fees');
  await form.getByLabel(/^Start Date/).fill('2026-11-02');
  await form.getByLabel(/^End Date/).fill('2026-11-30');
  await form.getByLabel(/^\$ Cost not to exceed/).fill('600');
  await expectAccessible(page);
  const save = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().endsWith('/purchase-authorizations'),
  );
  await form.getByRole('button', { name: 'SAVE' }).click();
  expect((await save).postDataJSON()).toMatchObject({
    save: true,
    amountCents: 60_000,
    fiscalCategory: 'syn-1001',
  });
  await expect(page.getByText(/PA-26-02385 saved/).first()).toBeVisible();

  // The saved request: its invoices, then Send for approval.
  await expect(page.getByText('Documents of PA-26-02381')).toBeVisible();
  await page.getByRole('button', { name: 'Send for approval' }).first().click();
  await expect(
    page.getByText('Purchase authorization PA-26-02381: Forwarded to case supervisor.').first(),
  ).toBeVisible();
  await expectAccessible(page);
});

test('the supervisor routes the funding approval: FISCAL WORKERS or all SUPERVISORS, then confirms', async ({
  page,
}) => {
  await page.goto(`/app/finance/cases/${SERVICE_CASE_IN_CARE.id}`);
  const decision = page.getByRole('group', { name: 'Decision: Case supervisor' });
  await expect(page.getByRole('heading', { name: 'Route Funding Approval' })).toBeVisible();
  await expect(decision.getByRole('tab', { name: 'Fiscal workers' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(decision.getByRole('radio', { name: /SYN Fiscal Worker One/ })).toBeVisible();
  await decision.getByRole('tab', { name: 'Supervisors' }).click();
  await expect(
    decision.getByText('Approval request will be assigned to all Fiscal Supervisors!'),
  ).toBeVisible();
  await decision.getByRole('tab', { name: 'Fiscal workers' }).click();
  await decision.getByRole('radio', { name: /SYN Fiscal Worker Two/ }).check();
  await expect(decision.getByRole('button', { name: 'Deny' })).toBeVisible();
  await decision.getByRole('button', { name: 'Send for finance approval' }).click();
  const dialog = page.getByRole('dialog', { name: 'Please confirm decision : Approved' });
  await expect(dialog).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Decision recorded: Forwarded to funding approval.').first()).toBeVisible();
  expect(posted.at(-1)).toMatchObject({ decision: 'approve', assignTo: NEXT_FUNDING.approvers[1]!.id });
});

test('finance: Funding approval redirect, Send for payment approval; Payment approval redirect, Approve payment', async ({
  page,
}) => {
  await page.goto('/app/finance/purchases');
  const tabs = page.getByRole('tablist', { name: 'Purchase authorization approvals' });
  await expect(tabs.getByRole('tab', { name: 'Funding approval' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Funding approval redirect PA-26-02383' }).click();
  await expect(page.getByRole('heading', { name: 'Purchase request details · PA-26-02383' })).toBeVisible();
  const funding = page.getByRole('group', { name: 'Decision: Funding approval' });
  await funding.getByLabel('Send to (Payment approval)').selectOption({ label: 'SYN Fiscal Worker Two' });
  await expectAccessible(page);
  await funding.getByRole('button', { name: 'Send for payment approval' }).click();
  await page
    .getByRole('dialog', { name: 'Please confirm decision : Approved' })
    .getByRole('button', { name: 'Confirm' })
    .click();
  await expect(page.getByText('Decision recorded: Forwarded to payment approval.').first()).toBeVisible();

  await tabs.getByRole('tab', { name: 'Payment approval' }).click();
  await page.getByRole('button', { name: 'Payment approval redirect PA-26-02384' }).click();
  const payment = page.getByRole('group', { name: 'Decision: Payment approval' });
  await payment.getByLabel('Payment method').selectOption('check');
  await payment.getByRole('button', { name: 'Approve payment' }).click();
  await page
    .getByRole('dialog', { name: 'Please confirm decision : Approved' })
    .getByRole('button', { name: 'Confirm' })
    .click();
  await expect(page.getByText('Decision recorded: Approved.').first()).toBeVisible();
  expect(posted.at(-1)).toMatchObject({ decision: 'approve', paymentMethod: 'check' });
  await expectAccessible(page);
});

test('the inbox finance tab shows the B13 columns and asks "Please confirm decision : Approved"', async ({
  page,
}) => {
  await page.route('**/api/v1/work/approvals', (route) => route.fulfill({ json: [PA_INBOX_ROW] }));
  await page.goto('/app/work/approvals');
  await page.getByRole('tab', { name: /^Finance pending approval/ }).click();
  for (const name of [
    'Case number',
    'Purchase auth ID',
    'Head of household',
    'Received date & time',
    'Submitted date & time',
    'Service type',
    'Service sub type',
    'Event description',
  ])
    await expect(page.getByRole('columnheader', { name })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'PA-26-02382' })).toBeVisible();
  await page.getByRole('button', { name: /^Approve Purchase authorization/ }).click();
  await expect(page.getByRole('dialog', { name: 'Please confirm decision : Approved' })).toBeVisible();
  await expectAccessible(page);
});
