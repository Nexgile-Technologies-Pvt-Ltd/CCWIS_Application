import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { ADOPTION_PLACED } from './fixtures-adoption';
import { ADOPTION_STEPPER_PLANNING } from './fixtures-adoption-281';
import { PERSONS } from './fixtures-cps-ir';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 282 (ADP3-23…3-42, ADP4-22): the adoption planning page's Adoption subsidy stop. The
 * tabs (Subsidy agreement, Subsidy rates, Subsidy downloads); the agreement form with today's start,
 * the 18th birthday as the end, the four agreement types, the adoptive parents from the provider, the
 * signature dates and signatures, the subsidy question and "Child placed by" (required, D7); the
 * supervisor's read-only view with Approve / Reject; the rates tab hosting the rate periods for
 * program adoption; the inbox link of an adoption rate. Zero WCAG 2.2 AA violations. Synthetic data.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const AID = ADOPTION_PLACED.id;
const STOP = `/app/casework/cases/${CASE_ID}/adoption/${AID}/adoption-subsidy`;
const PROVIDER = {
  id: '0199c000-0000-7000-8000-0000000000p2',
  providerId: 'SYN-P-6002',
  name: 'SYN Adoptive Home Larch',
  caregiver1: 'SYN Avery Larchmont',
  caregiver2: 'SYN Jordan Larchmont',
};
const TYPES = [
  'title-iv-e-adoption-medicaid-only',
  'title-iv-e-adoption-non-recurring-only',
  'state-adoption',
  'title-iv-e-adoption',
];
const CODES: Record<string, { key: string; label: string }[]> = {
  'subsidy-agreement-type': [
    { key: TYPES[0]!, label: 'Adoption Title IV-E Agreement Medicaid Only' },
    { key: TYPES[1]!, label: 'Adoption Title IV-E Agreement non-recurring expense only' },
    { key: TYPES[2]!, label: 'State/Tribal Adoption Assistance Agreement' },
    { key: TYPES[3]!, label: 'Title IV-E Adoption assistance agreement' },
  ],
  'subsidy-placed-from': [{ key: 'within-state', label: 'Within State' }],
  'subsidy-placed-by': [{ key: 'title-iv-e-agency', label: 'Title IV-E Agency' }],
};

const STEPPER = {
  ...ADOPTION_STEPPER_PLANNING,
  stops: ADOPTION_STEPPER_PLANNING.stops.map((s) =>
    s.key === 'adoption-planning'
      ? { ...s, done: true }
      : s.key === 'adoption-subsidy'
        ? { ...s, locked: false, waitingFor: [] }
        : s,
  ),
  subsidy: null as unknown,
};

const agreement = (o: Record<string, unknown> = {}) => ({
  id: 'SYN-adp-agr-1',
  version: 2,
  childPersonId: PERSONS.child.id,
  status: 'review',
  agreementType: 'title-iv-e-adoption',
  startOn: '2026-11-03',
  endOn: '2032-09-14',
  underAppeal: false,
  offered: true,
  offerAcceptedOn: '2026-10-20',
  provider1: PROVIDER,
  provider2: null,
  parent1: PROVIDER.caregiver1,
  parent2: PROVIDER.caregiver2,
  provider2Id: PROVIDER.providerId,
  singleParent: false,
  signer1SignedOn: '2026-08-01',
  signer2SignedOn: '2026-08-01',
  directorSignedOn: '2026-08-01',
  signatures: {
    signer1: {
      method: 'typed',
      typedName: 'SYN Avery Larchmont',
      capturedAt: '2026-11-05T15:00:00Z',
      capturedBy: 'u',
    },
    director: {
      method: 'typed',
      typedName: 'SYN Director Designee',
      capturedAt: '2026-11-05T15:00:00Z',
      capturedBy: 'u',
    },
  },
  onlyIfSubsidyPaid: true,
  medicalOnly: false,
  comments: null,
  placedFrom: 'within-state',
  placedBy: 'title-iv-e-agency',
  iveDeterminationId: null,
  originCaseId: null,
  submittedAt: '2026-11-05T15:00:00Z',
  submittedByName: 'SYN Worker Lee',
  decidedAt: null,
  decidedByName: null,
  decisionNote: null,
  updatedAt: '2026-11-05T15:00:00Z',
  updatedByName: 'SYN Worker Lee',
  checks: [
    { key: 'required-fields', label: 'Required fields', met: true, detail: 'Done' },
    { key: 'signer-dates', label: 'Signature dates', met: true, detail: 'Done' },
    { key: 'signatures', label: 'Signatures', met: true, detail: 'Done' },
  ],
  approval: null,
  ...o,
});

const list = (agreements: unknown[], canEdit = true) => ({
  caseId: CASE_ID,
  childPersonId: PERSONS.child.id,
  adoptionId: AID,
  types: TYPES,
  canEdit,
  defaults: { startOn: '2026-11-12', endOn: '2032-09-14', provider: PROVIDER },
  agreements,
});

interface Call {
  method: string;
  path: string;
  body: unknown;
}

async function setup(page: Page, agreements: unknown, stepper: unknown = STEPPER) {
  const calls: Call[] = [];
  await mockApi(page);
  for (const [key, values] of Object.entries(CODES))
    await page.route(`**/api/v1/config/code-tables/${key}/values`, (route) =>
      route.fulfill({ json: values }),
    );
  await page.route(`**/api/v1/casework/adoptions/${AID}/stepper`, (route) =>
    route.fulfill({ json: stepper }),
  );
  await page.route(new RegExp(`/api/v1/finance/cases/${CASE_ID}/adoption-subsidy-agreements`), (route) => {
    if (route.request().method() === 'POST') {
      calls.push({ method: 'POST', path: 'create', body: route.request().postDataJSON() });
      return route.fulfill({ status: 201, json: { id: 'SYN-adp-agr-1', version: 1 } });
    }
    return route.fulfill({ json: agreements });
  });
  await page.route('**/api/v1/finance/adoption-subsidy-agreements/**', (route) => {
    calls.push({ method: route.request().method(), path: route.request().url(), body: null });
    return route.fulfill({
      status: 201,
      json: { id: 'SYN-adp-agr-1', message: 'Subsidy agreement submitted successfully.' },
    });
  });
  await page.route('**/api/v1/work/approvals/*/decide', (route) => {
    calls.push({ method: 'POST', path: 'decide', body: route.request().postDataJSON() });
    return route.fulfill({ status: 201, json: { toast: 'Subsidy agreement approved successfully.' } });
  });
  return calls;
}

const tabs = (page: Page) => page.getByRole('tablist', { name: 'Adoption subsidy tabs' });

test('the agreement form: tabs, today and the 18th birthday, the four types, the adoptive parents (ADP3-23…3-28)', async ({
  page,
}) => {
  const calls = await setup(page, list([]));
  await page.goto(STOP);
  await expect(tabs(page).getByRole('tab')).toHaveText([
    /Subsidy agreement/,
    /Subsidy rates/,
    /Subsidy downloads/,
  ]);
  await expect(page.getByLabel('Start date')).toHaveValue('2026-11-12');
  await expect(page.getByText(/The first day of the payment/)).toBeVisible();
  await expect(page.getByLabel('End date')).toHaveValue(/2032/);
  const types = page.getByLabel('Assistance agreement type');
  await expect(types.locator('option')).toHaveCount(5);
  await expect(page.getByText('SYN Adoptive Home Larch · Provider ID SYN-P-6002')).toBeVisible();
  await expect(page.getByText('SYN Avery Larchmont')).toBeVisible();
  await expect(page.getByText('SYN Jordan Larchmont')).toBeVisible();
  await expect(page.getByLabel('Child placed by')).toBeVisible();
  await expect(
    page.getByText('Save the adoption subsidy details before adding the documents.'),
  ).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Start date').fill('2026-11-03');
  await types.selectOption({ label: 'Title IV-E Adoption assistance agreement' });
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByText('Adoption subsidy agreement saved as a draft.')).toBeVisible();
  expect(calls.find((c) => c.path === 'create')?.body).toMatchObject({
    childPersonId: PERSONS.child.id,
    startOn: '2026-11-03',
    agreementType: 'title-iv-e-adoption',
    // Increment 287 (found by the live walk): the provider on the screen is the one saved.
    provider1RefId: PROVIDER.id,
  });
});

test('send for approval checks the two required signatures first (ADP3-26, ADP3-27)', async ({ page }) => {
  await setup(page, list([agreement({ status: 'incomplete', signatures: {}, submittedAt: null })]));
  await page.goto(STOP);
  await page.getByRole('button', { name: 'Edit the agreement' }).click();
  await expect(page.getByRole('checkbox', { name: 'Single parent adoption' })).toBeVisible();
  await page.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText('Please add a signature.')).toHaveCount(2);
  await expectAccessible(page);
});

test('the supervisor sees every value and approves (ADP3-31, ADP3-32)', async ({ page }) => {
  const calls = await setup(page, list([agreement({ approval: { id: 'SYN-ap-282', version: 1 } })], false), {
    ...STEPPER,
    canWork: false,
  });
  await page.goto(STOP);
  await expect(page.getByText('Approval status: Review')).toBeVisible();
  await expect(page.getByText('Title IV-E Adoption assistance agreement')).toBeVisible();
  await expect(page.getByText('Title IV-E Agency')).toBeVisible();
  await expect(page.getByText('SYN Director Designee')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(page.getByText('Give the reason for the rejection.')).toBeVisible();
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText('Subsidy agreement approved successfully.')).toBeVisible();
  expect(calls.find((c) => c.path === 'decide')?.body).toMatchObject({ decision: 'approve' });
});

test('the rates tab hosts the rate periods for program adoption; downloads print the agreement (ADP3-35)', async ({
  page,
}) => {
  await setup(page, list([agreement({ status: 'approved' })]), {
    ...STEPPER,
    subsidy: {
      id: 'SYN-adp-agr-1',
      status: 'approved',
      agreementType: 'title-iv-e-adoption',
      startOn: '2026-11-03',
      endOn: '2032-09-14',
    },
  });
  let program = '';
  await page.route(new RegExp(`/api/v1/finance/cases/${CASE_ID}/subsidy-rates`), (route) => {
    program = new URL(route.request().url()).searchParams.get('program') ?? '';
    return route.fulfill({
      json: {
        caseId: CASE_ID,
        caseNumber: 'SC-26-00042',
        childPersonId: PERSONS.child.id,
        program: 'adoption',
        canWork: true,
        agreement: {
          id: 'SYN-adp-agr-1',
          status: 'approved',
          agreementType: 'title-iv-e-adoption',
          startOn: '2026-11-03',
          endOn: '2032-09-14',
          providers: [{ id: PROVIDER.id, providerId: PROVIDER.providerId, name: PROVIDER.name }],
        },
        periods: [],
        defaults: { transactionOn: '2026-11-12', beginOn: '2026-11-03', endOn: '2027-11-02' },
        addBlockedReason: null,
        cap: { capCents: 76000, aboveCap: 'state-office-approval', message: null },
        rail: { current: null, nextPeriodBy: null, pending: null },
        parameters: { monthsPerYear: 12, daysPerYear: 365, rateMaxDays: 365, rateDefaultYears: 1 },
      },
    });
  });
  await page.goto(`${STOP}/rates`);
  await expect(tabs(page).getByRole('tab', { name: /Subsidy rates/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Add' })).toBeVisible();
  expect(program).toBe('adoption');
  await expectAccessible(page);
  // Increment 287 (found by the live walk): + Add shows the defaults (start = agreement start).
  await page.getByRole('button', { name: 'Add' }).click();
  const add = page.getByRole('dialog', { name: 'Add subsidy review/rates' });
  await expect(add.getByRole('textbox', { name: 'Transaction date' })).toHaveValue('2026-11-12');
  await expect(add.getByRole('textbox', { name: 'Start date' })).toHaveValue('2026-11-03');
  await expect(add.getByRole('textbox', { name: 'End date' })).toHaveValue('2027-11-02');
  await add.getByRole('button', { name: 'Cancel' }).click();
  await tabs(page)
    .getByRole('tab', { name: /Subsidy downloads/ })
    .click();
  await expect(page).toHaveURL(/adoption-subsidy\/downloads$/);
  await expect(page.getByRole('button', { name: 'Print the adoption subsidy agreement' })).toBeVisible();
  await expectAccessible(page);
});

test('the inbox link of an adoption rate opens the Subsidy rates tab (ADP3-39)', async ({ page }) => {
  await setup(page, list([agreement({ status: 'approved' })]));
  await page.route('**/api/v1/finance/subsidy-rates/SYN-rate-9', (route) =>
    route.fulfill({
      json: {
        id: 'SYN-rate-9',
        agreementId: 'SYN-adp-agr-1',
        caseId: CASE_ID,
        childPersonId: ADOPTION_PLACED.childPersonId,
        program: 'adoption',
      },
    }),
  );
  await page.route(`**/api/v1/casework/cases/${CASE_ID}/adoptions`, (route) =>
    route.fulfill({ json: [ADOPTION_PLACED] }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}/subsidy-rates/SYN-rate-9`);
  await expect(page).toHaveURL(new RegExp(`/adoption/${AID}/adoption-subsidy/rates$`));
});
