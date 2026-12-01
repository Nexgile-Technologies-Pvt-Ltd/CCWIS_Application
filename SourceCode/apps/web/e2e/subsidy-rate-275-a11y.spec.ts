import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSONS } from './fixtures-cps-ir';
import { GUARDIANSHIP_PLANNING, GUARDIANSHIP_STEPS } from './fixtures-adoption';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 275 (GAP3-10…3-21, ADP3-35…3-42): the Guardianship planning "Subsidy rate" step: the
 * agreement dates with the court-order note, the rate list (provider ID, begin, end, monthly amount,
 * daily rate, override, approval date, status), "+ Add" with its defaults and the daily rate, "+ Add"
 * disabled while a period waits, the supervisor's Approved / Denied with a reason, the rail (current
 * rate, daily rate, next renewal, waiting for approval) and the inbox deep link. Zero WCAG 2.2 AA
 * violations. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const GID = GUARDIANSHIP_PLANNING.id;
const STEP = `/app/casework/cases/${CASE_ID}/guardianship/${GID}/subsidy-rate`;
const AGREEMENT = 'SYN-agr-275';

const period = (o: Record<string, unknown>) => ({
  id: 'SYN-rate-1',
  version: 3,
  status: 'approved',
  endEarly: false,
  provider: { id: 'SYN-prv-1', providerId: 'SYN-PRV-275', name: 'SYN Guardian Home Aspen' },
  rateType: 'negotiated',
  transactionOn: null,
  beginOn: '2026-01-29',
  endOn: '2027-01-28',
  approvedEndOn: '2027-01-28',
  monthlyCents: 55000,
  dailyCents: 1808,
  negotiatedOn: '2026-01-20',
  approvalOn: '2026-02-01',
  rateOverride: false,
  capCents: 76000,
  stateOfficeApproved: null,
  stateOfficeApprovedOn: null,
  specialNeeds: null,
  specialNeedsBasis: null,
  relationship: null,
  notes: null,
  decisionNote: null,
  submittedAt: '2026-01-30T15:00:00Z',
  decidedAt: '2026-02-01T15:00:00Z',
  approval: null,
  ...o,
});

const view = (periods: unknown[], extra: Record<string, unknown> = {}) => ({
  caseId: CASE_ID,
  caseNumber: 'SC-26-00042',
  childPersonId: PERSONS.child.id,
  program: 'guardianship',
  canWork: true,
  agreement: {
    id: AGREEMENT,
    status: 'approved',
    agreementType: 'title-iv-e-guardianship',
    startOn: '2026-01-29',
    endOn: '2042-03-03',
    providers: [{ id: 'SYN-prv-1', providerId: 'SYN-PRV-275', name: 'SYN Guardian Home Aspen' }],
  },
  periods,
  defaults: { transactionOn: '2026-11-12', beginOn: '2027-01-29', endOn: '2028-01-28' },
  addBlockedReason: null,
  cap: {
    capCents: 76000,
    aboveCap: 'refuse',
    message: 'The monthly amount cannot exceed the foster care rate of $760.00.',
  },
  rail: {
    current: {
      monthlyCents: 55000,
      dailyCents: 1808,
      beginOn: '2026-01-29',
      endOn: '2027-01-28',
      daysLeft: 78,
    },
    nextPeriodBy: '2027-01-29',
    pending: null,
  },
  parameters: { monthsPerYear: 12, daysPerYear: 365, rateMaxDays: 365, rateDefaultYears: 1 },
  ...extra,
});

/** The steps with the closing checklist saved: the subsidy rate step is open. */
const STEPS = {
  ...GUARDIANSHIP_STEPS,
  caseId: CASE_ID,
  steps: GUARDIANSHIP_STEPS.steps.map((s) =>
    s.key === 'closing'
      ? { ...s, status: 'saved' }
      : s.key === 'subsidy-rate'
        ? { ...s, status: 'approved', available: true, locked: false, lockedReason: null }
        : s,
  ),
};

async function setup(page: Page, rates: unknown) {
  await mockApi(page);
  await page.route(`**/api/v1/casework/guardianships/${GID}/steps`, (route) =>
    route.fulfill({ json: STEPS }),
  );
  await page.route(new RegExp(`/api/v1/finance/cases/${CASE_ID}/subsidy-rates`), (route) =>
    route.fulfill({ json: rates }),
  );
}

async function openRail(page: Page) {
  const toggle = page.getByRole('button', { name: 'Show guardianship at a glance' });
  if (await toggle.isVisible()) await toggle.click();
}

test('the rate list, the agreement dates and the rail (GAP3-10, GAP3-21)', async ({ page }) => {
  await setup(page, view([period({})]));
  await page.goto(STEP);
  await expect(page.getByRole('heading', { name: '5. Subsidy rate', level: 2 })).toBeVisible();
  await expect(page.getByText('Taken from the court order of custody and guardianship.')).toBeVisible();
  const grid = page.getByRole('table', { name: 'Rate list' });
  await expect(grid.getByRole('columnheader', { name: 'Provider ID' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'SYN-PRV-275' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: '$550.00' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: '$18.08' })).toBeVisible();
  await expect(grid.getByText('Approved', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add' })).toBeEnabled();
  await openRail(page);
  const rail = page.getByRole('complementary').getByRole('region', { name: 'Subsidy rate' });
  await expect(rail.getByText('Current monthly amount')).toBeVisible();
  await expect(rail.getByText('78 days left')).toBeVisible();
  await expect(rail.getByText(/New rate period needed by/)).toBeVisible();
  await expectAccessible(page);
});

test('+ Add opens the dialog with the defaults and the daily rate, and saves (GAP3-11, GAP3-12)', async ({
  page,
}) => {
  await setup(page, view([period({})]));
  let sent: Record<string, unknown> | null = null;
  await page.route(`**/api/v1/finance/subsidy-agreements/${AGREEMENT}/rates`, (route) => {
    sent = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({ status: 201, json: { id: 'SYN-rate-2', version: 1 } });
  });
  let submitted = false;
  await page.route('**/api/v1/finance/subsidy-rates/SYN-rate-2/transitions/submit', (route) => {
    submitted = true;
    return route.fulfill({ status: 201, json: {} });
  });
  await page.goto(STEP);
  await page.getByRole('button', { name: 'Add' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add subsidy review/rates' });
  await expect(dialog.getByLabel('Rate begin date')).toHaveValue('2027-01-29');
  await expect(dialog.getByLabel('Rate end date')).toHaveValue('2028-01-28');
  await dialog.getByLabel('Negotiated monthly amount').fill('550');
  await expect(dialog.getByText('Daily rate for partial months: $18.08.')).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Save and send for approval' }).click();
  await expect(page.getByText('Rate submitted for supervisor approval.')).toBeVisible();
  expect(sent).toMatchObject({ beginOn: '2027-01-29', endOn: '2028-01-28', monthlyCents: 55000 });
  expect(submitted).toBe(true);
});

test('+ Add is disabled while a period waits; the worker can send an incomplete one (ADP3-37, ADP3-38)', async ({
  page,
}) => {
  await setup(
    page,
    view(
      [
        period({}),
        period({
          id: 'SYN-rate-2',
          status: 'incomplete',
          beginOn: '2027-01-29',
          endOn: '2028-01-28',
          approvedEndOn: null,
          approvalOn: null,
        }),
      ],
      {
        addBlockedReason:
          'A rate period is incomplete or waiting for approval; finish it before adding a new one.',
      },
    ),
  );
  await page.goto(STEP);
  await expect(page.getByRole('button', { name: 'Add' })).toBeDisabled();
  await expect(page.getByText(/finish it before adding a new one/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Send for approval the rate from/ })).toBeVisible();
  await expectAccessible(page);
});

test('the supervisor approves or denies with a reason (GAP3-15, GAP3-16, ADP3-40)', async ({ page }) => {
  await setup(
    page,
    view(
      [
        period({
          status: 'review',
          approvedEndOn: null,
          approvalOn: null,
          approval: { id: 'SYN-ap-275', version: 1 },
        }),
      ],
      { canWork: false, rail: { current: null, nextPeriodBy: null, pending: null } },
    ),
  );
  let decision: Record<string, unknown> | null = null;
  await page.route('**/api/v1/work/approvals/SYN-ap-275/decide', (route) => {
    decision = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({ status: 201, json: {} });
  });
  await page.goto(STEP);
  await expect(page.getByRole('heading', { name: /Approval status: Review/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add' })).toHaveCount(0);
  await page.getByLabel('Denied').check();
  const submit = page.getByRole('button', { name: 'Submit', exact: true });
  await expect(submit).toBeDisabled();
  await page.getByLabel('Reason for the denial').fill('SYN: renegotiate the amount');
  await expectAccessible(page);
  await submit.click();
  await expect(page.getByText('Agreement rate updated: denied.')).toBeVisible();
  expect(decision).toMatchObject({ decision: 'return', note: 'SYN: renegotiate the amount' });
});

test('the inbox deep link opens the subsidy rate step (GAP3-14)', async ({ page }) => {
  await setup(page, view([period({})]));
  await page.route('**/api/v1/finance/subsidy-rates/SYN-rate-1', (route) =>
    route.fulfill({
      json: {
        id: 'SYN-rate-1',
        agreementId: AGREEMENT,
        caseId: CASE_ID,
        childPersonId: PERSONS.child.id,
        program: 'guardianship',
      },
    }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}/subsidy-rates/SYN-rate-1`);
  await expect(page).toHaveURL(new RegExp(`/guardianship/${GID}/subsidy-rate$`));
  await expect(page.getByRole('heading', { name: '5. Subsidy rate', level: 2 })).toBeVisible();
});
