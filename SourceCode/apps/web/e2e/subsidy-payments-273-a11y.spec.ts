import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PAYMENT_RUN } from './fixtures-finance';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { pickSection } from './sub-sections';

/**
 * Increment 273 (ADP4-39; ADR-014): the subsidy payment run on the Payments page and its run page,
 * and the case's Payments section (child details, the payment history grid with the video's columns)
 * with the right rail facts from real data (current rate, last and next payment, suspension). Zero
 * WCAG 2.2 AA violations at every configured width. Synthetic data only.
 */
const SUBSIDY_RUN = {
  ...PAYMENT_RUN,
  id: '0199c000-0000-7000-8000-0000000273r1',
  type: 'subsidy',
  periodMonth: '2026-10-01',
  paymentCount: 2,
  totalCents: 83930,
  iveCents: 55000,
  hidden: { payments: 0, other: 0 },
  payments: [],
  maintenanceAdjustments: [],
  subsidyPayments: [
    {
      id: 'SYN-sp-1',
      agreementId: 'SYN-agr-1',
      program: 'guardianship',
      childName: 'SYN Child Rowan',
      providerName: 'SYN Guardian Home Aspen',
      paymentNumber: 'PAY-0000101',
      detailNumber: 'PD-0000201',
      periodMonth: '2026-10-01',
      serviceFrom: '2026-10-01',
      serviceTo: '2026-10-31',
      days: 31,
      monthlyCents: 55000,
      dailyRateCents: 1808,
      amountCents: 55000,
      fundingSource: 'title-iv-e',
      status: 'draft',
    },
    {
      id: 'SYN-sp-2',
      agreementId: 'SYN-agr-2',
      program: 'adoption',
      childName: 'SYN Child Willow',
      providerName: 'SYN Adoptive Home Birch',
      paymentNumber: 'PAY-0000102',
      detailNumber: 'PD-0000202',
      periodMonth: '2026-10-01',
      serviceFrom: '2026-10-10',
      serviceTo: '2026-10-31',
      days: 22,
      monthlyCents: 40000,
      dailyRateCents: 1315,
      amountCents: 28930,
      fundingSource: 'state',
      status: 'draft',
    },
  ],
};

const CHILD = '0199c000-0000-7000-8000-0000000273c1';
const CASE_PAYMENTS = {
  caseId: SERVICE_CASE_IN_CARE.id,
  caseNumber: SERVICE_CASE_IN_CARE.caseNumber,
  today: '2026-11-11',
  children: [
    {
      personId: CHILD,
      name: 'SYN Child Rowan',
      personNumber: 'SYN-P-273',
      birthDate: '2016-03-01',
      age: 10,
      sex: 'female',
    },
  ],
  agreements: [
    {
      id: 'SYN-agr-1',
      program: 'guardianship',
      agreementType: 'title-iv-e-guardianship',
      status: 'approved',
      childPersonId: CHILD,
      startOn: '2025-01-29',
      endOn: '2034-03-01',
      currentRate: {
        ratePeriodId: 'SYN-rp-2',
        beginOn: '2026-01-29',
        endOn: '2027-01-28',
        monthlyCents: 55000,
        dailyRateCents: 1808,
        payeeName: 'SYN Guardian Home Aspen',
      },
      suspension: { state: 'pending', fromOn: '2026-11-20', toOn: null, reason: 'other' },
      lastPayment: { paymentDate: '2026-10-05', periodMonth: '2026-10-01', amountCents: 55000 },
      nextPaymentMonth: '2026-11',
    },
  ],
  payments: [
    {
      id: 'SYN-sp-1',
      agreementId: 'SYN-agr-1',
      childPersonId: CHILD,
      paymentNumber: 'PAY-0000101',
      detailNumber: 'PD-0000201',
      paymentDate: '2026-10-05',
      program: 'guardianship',
      status: 'paid',
      periodMonth: '2026-10-01',
      serviceFrom: '2026-10-01',
      serviceTo: '2026-10-31',
      days: 31,
      amountCents: 55000,
      fundingSource: 'title-iv-e',
      payeeName: 'SYN Guardian Home Aspen',
    },
    {
      id: 'SYN-sp-0',
      agreementId: 'SYN-agr-1',
      childPersonId: CHILD,
      paymentNumber: 'PAY-0000090',
      detailNumber: 'PD-0000190',
      paymentDate: '2026-09-04',
      program: 'guardianship',
      status: 'paid',
      periodMonth: '2026-09-01',
      serviceFrom: '2026-09-01',
      serviceTo: '2026-09-30',
      days: 30,
      amountCents: 55000,
      fundingSource: 'title-iv-e',
      payeeName: 'SYN Guardian Home Aspen',
    },
  ],
};

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

/** The rail is collapsed by default below 80rem (increment 199); open it where it is. */
async function openRail(page: Page, name: string) {
  const show = page.getByRole('button', { name: `Show ${name}` });
  if (await show.isVisible()) await show.click();
  return page.getByRole('complementary', { name });
}

test('the Payments page creates the subsidy run of the month', async ({ page }) => {
  const posted: unknown[] = [];
  await page.route('**/api/v1/finance/runs', (route) =>
    route.request().method() === 'POST'
      ? (posted.push(route.request().postDataJSON()), route.fulfill({ status: 201, json: SUBSIDY_RUN }))
      : route.fallback(),
  );
  await page.goto('/app/finance');
  const create = page.getByRole('button', { name: 'Create the subsidy run' });
  await expect(create).toBeVisible();
  await expectAccessible(page);
  await create.click();
  await expect(page.getByText('Subsidy run created.')).toBeVisible();
  expect(posted).toEqual([expect.objectContaining({ type: 'subsidy' })]);
});

test('a subsidy run lists its lines with Payment and Detail IDs, payee and funding', async ({ page }) => {
  await page.route(`**/api/v1/finance/runs/${SUBSIDY_RUN.id}`, (route) =>
    route.fulfill({ json: SUBSIDY_RUN }),
  );
  await page.goto(`/app/finance/runs/${SUBSIDY_RUN.id}`);
  await expect(page.getByRole('heading', { name: 'Subsidy payments', level: 2 })).toBeVisible();
  const grid = page.getByRole('table', { name: 'Subsidy payments' });
  for (const name of ['Payment ID', 'Detail ID', 'Payee', 'Child', 'Type', 'Service', 'Days', 'Amount'])
    await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'SYN Adoptive Home Birch' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Adoption subsidy' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: '$289.30' })).toBeVisible();
  await expectAccessible(page);
});

test('the case Payments section: child details, the payment history and the rail facts', async ({ page }) => {
  await page.route(`**/api/v1/finance/cases/${SERVICE_CASE_IN_CARE.id}/subsidy-payments`, (route) =>
    route.fulfill({ json: CASE_PAYMENTS }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await pickSection(page, 'tab', { name: 'Payments', exact: true });
  await expect(page.getByRole('heading', { name: 'Payment history', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Child details', level: 2 })).toBeVisible();
  await expect(page.getByText('SYN-P-273')).toBeVisible();
  const grid = page.getByRole('table', { name: 'Subsidy payment history' });
  for (const name of [
    'Payment ID',
    'Payment detail ID',
    'Payment date',
    'Payment type',
    'Payment status',
    'Service start date',
    'Service end date',
    'Payment amount',
  ])
    await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'PAY-0000101' })).toBeVisible();
  const rail = await openRail(page, 'Case at a glance');
  await expect(rail.getByRole('heading', { name: 'Guardianship subsidy' })).toBeVisible();
  await expect(rail.getByText('$550.00 a month')).toBeVisible();
  await expect(rail.getByText('Waiting for the supervisor', { exact: true })).toBeVisible();
  await expect(rail.getByText('November 2026')).toBeVisible();
  await expectAccessible(page);
});

test('the case Payments section says when there is nothing yet', async ({ page }) => {
  await page.route(`**/api/v1/finance/cases/${SERVICE_CASE_IN_CARE.id}/subsidy-payments`, (route) =>
    route.fulfill({ json: { ...CASE_PAYMENTS, children: [], agreements: [], payments: [] } }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await pickSection(page, 'tab', { name: 'Payments', exact: true });
  await expect(page.getByText('No subsidy payments for this case yet.')).toBeVisible();
  await expectAccessible(page);
});
