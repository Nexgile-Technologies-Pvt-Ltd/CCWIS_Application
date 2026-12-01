import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSONS } from './fixtures-cps-ir';
import { GUARDIANSHIP_PLANNING, GUARDIANSHIP_STEPS } from './fixtures-adoption';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 279 (GAP1-43; the client documents' switch rule): the "Agreement changes" on the
 * guardianship planning Agreement step: who is paid (primary and secondary with provider IDs), the
 * switch refused without the secondary's own provider ID, the switch form (effective date, from / to,
 * reason, notes) sent for approval, the extension form (to the day before the 21st birthday), the
 * supervisor's Approved / Denied with a reason, the next-step notice after an approved switch, the
 * rail and the inbox deep link. Zero WCAG 2.2 AA violations. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const GID = GUARDIANSHIP_PLANNING.id;
const AT = `/app/casework/cases/${CASE_ID}/guardianship/${GID}/agreement`;
const AGREEMENT = '0199c000-0000-7000-8000-0000000279a1';
const REASONS = [
  { key: 'death', label: 'Death of the primary guardian or adoptive parent' },
  { key: 'divorce-separation', label: 'Divorce or separation' },
  { key: 'other', label: 'Other' },
];
const P1 = { id: 'SYN-prv-1', providerId: 'SYN-PRV-2791', name: 'SYN Kin Home Alder' };
const P2 = { id: 'SYN-prv-2', providerId: 'SYN-PRV-2792', name: 'SYN Kin Home Birch' };

const APPROVED = {
  id: AGREEMENT,
  version: 4,
  childPersonId: GUARDIANSHIP_PLANNING.childPersonId,
  program: 'guardianship',
  status: 'approved',
  agreementType: 'title-iv-e-guardianship',
  startOn: '2026-01-29',
  endOn: '2028-06-01',
  signer1SignedOn: '2026-01-10',
  signer2SignedOn: null,
  directorSignedOn: '2026-01-11',
  signatures: {},
  signedDocumentUploaded: true,
  checklistAnswers: { tanf: 'no' },
  iveDeterminationId: null,
  submittedAt: '2026-01-11T16:00:00Z',
  submittedByName: 'SYN Caseworker',
  decidedAt: '2026-01-12T16:00:00Z',
  decidedByName: 'SYN Supervisor',
  decisionNote: null,
  updatedAt: '2026-01-12T16:00:00Z',
  updatedByName: 'SYN Supervisor',
  checks: [],
  approval: null,
};
const CHECKLIST = {
  version: 1,
  definition: {
    key: 'finance.gap-finalization-checklist',
    version: 1,
    sections: [
      {
        key: 'finalization',
        label: 'Finalization checklist',
        fields: [
          {
            key: 'tanf',
            label: 'Is the child receiving cash assistance (TANF)?',
            type: 'radio',
            codeTable: 'yes-no',
            required: true,
          },
        ],
      },
    ],
  },
};

const change = (o: Record<string, unknown>) => ({
  id: 'SYN-chg-1',
  version: 1,
  kind: 'switch-payee',
  status: 'review',
  effectiveOn: '2026-11-12',
  from: P1,
  to: P2,
  extendTo: null,
  reason: 'death',
  notes: 'SYN: primary guardian deceased',
  ratePeriodId: null,
  decisionNote: null,
  submittedAt: '2026-11-12T15:00:00Z',
  decidedAt: null,
  approval: null,
  ...o,
});

const view = (extra: Record<string, unknown> = {}, agreement: Record<string, unknown> = {}) => ({
  caseId: CASE_ID,
  caseNumber: 'SC-26-00042',
  childPersonId: PERSONS.child.id,
  program: 'guardianship',
  canWork: true,
  redetermination:
    'An extension past 18 is redetermined every year: the family sends the redetermination documentation each year, and payments continue only while the youth stays eligible, at the latest until the day before the 21st birthday.',
  agreement: {
    id: AGREEMENT,
    status: 'approved',
    startOn: '2026-01-29',
    endOn: '2028-06-01',
    originalEndOn: '2028-06-01',
    extendedTo: null,
    latestExtensionEnd: '2031-05-31',
    maxExtendedAge: 21,
    primary: P1,
    secondary: P2,
    switchAllowed: true,
    switchBlockedReason: null,
    ...agreement,
  },
  changes: [],
  blockedReason: null,
  nextRate: null,
  rail: { extendedTo: null, originalEndOn: null, lastSwitchOn: null, pending: null },
  ...extra,
});

async function setup(page: Page, data: unknown) {
  await mockApi(page);
  await page.route(`**/api/v1/casework/guardianships/${GID}/steps`, (route) =>
    route.fulfill({
      json: {
        ...GUARDIANSHIP_STEPS,
        caseId: CASE_ID,
        steps: GUARDIANSHIP_STEPS.steps.map((s) =>
          s.key === 'agreement' ? { ...s, status: 'approved', available: true, locked: false } : s,
        ),
      },
    }),
  );
  await page.route(`**/api/v1/finance/cases/${CASE_ID}/subsidy-agreements*`, (route) =>
    route.fulfill({
      json: {
        caseId: CASE_ID,
        program: 'guardianship',
        types: ['title-iv-e-guardianship'],
        canEdit: true,
        agreements: [APPROVED],
      },
    }),
  );
  await page.route('**/api/v1/work/forms/finance.gap-finalization-checklist', (route) =>
    route.fulfill({ json: CHECKLIST }),
  );
  await page.route('**/api/v1/config/code-tables/subsidy-switch-reason/values', (route) =>
    route.fulfill({ json: REASONS }),
  );
  await page.route('**/api/v1/config/code-tables/yes-no/values', (route) =>
    route.fulfill({
      json: [
        { key: 'yes', label: 'Yes' },
        { key: 'no', label: 'No' },
      ],
    }),
  );
  await page.route('**/api/v1/approvals/subjects/finance.subsidy-agreement/**', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route(new RegExp(`/api/v1/finance/cases/${CASE_ID}/subsidy-changes`), (route) =>
    route.fulfill({ json: data }),
  );
}

async function openRail(page: Page) {
  const toggle = page.getByRole('button', { name: 'Show guardianship at a glance' });
  if (await toggle.isVisible()) await toggle.click();
}

test('who is paid, the agreement end and the switch form sent for approval', async ({ page }) => {
  await setup(page, view());
  let sent: Record<string, unknown> | null = null;
  await page.route(`**/api/v1/finance/subsidy-agreements/${AGREEMENT}/switches`, (route) => {
    sent = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({ status: 201, json: { id: 'SYN-chg-1' } });
  });
  await page.goto(AT);
  await expect(page.getByRole('heading', { name: 'Agreement changes', level: 3 })).toBeVisible();
  await expect(page.getByText('SYN Kin Home Alder · provider ID SYN-PRV-2791')).toBeVisible();
  await expect(page.getByText('SYN Kin Home Birch · provider ID SYN-PRV-2792')).toBeVisible();
  await expect(page.getByText('May 31, 2031 (the day before the birthday at age 21)')).toBeVisible();
  await expect(page.getByText(/redetermined every year/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Switch guardian' }).click();
  await expect(page.getByLabel('From (current primary)')).toHaveValue('SYN Kin Home Alder · SYN-PRV-2791');
  await expect(page.getByLabel('To (new primary)')).toHaveValue('SYN Kin Home Birch · SYN-PRV-2792');
  const submit = page.getByRole('button', { name: 'Submit for approval' });
  await expect(submit).toBeDisabled();
  await page.getByLabel(/Effective date/).fill('2026-11-12');
  await page.getByLabel('Reason (required)').selectOption('death');
  await expect(submit).toBeEnabled();
  await expectAccessible(page);
  await submit.click();
  await expect(page.getByText('The guardian switch was sent for supervisor approval.')).toBeVisible();
  expect(sent).toMatchObject({ effectiveOn: '2026-11-12', reason: 'death', toProviderRefId: P2.id });
});

test('no switch without the secondary guardian’s own provider ID; the extension form', async ({ page }) => {
  await setup(
    page,
    view(
      {},
      {
        secondary: null,
        switchAllowed: false,
        switchBlockedReason:
          'A switch needs both the primary and the secondary guardian with their own provider ID.',
      },
    ),
  );
  let sent: Record<string, unknown> | null = null;
  await page.route(`**/api/v1/finance/subsidy-agreements/${AGREEMENT}/extensions`, (route) => {
    sent = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({ status: 201, json: { id: 'SYN-chg-2' } });
  });
  await page.goto(AT);
  await expect(page.getByText('No provider ID of their own')).toBeVisible();
  await expect(page.getByText(/A switch needs both the primary and the secondary guardian/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch guardian' })).toBeDisabled();
  await page.getByRole('button', { name: 'Extend past 18' }).click();
  const submit = page.getByRole('button', { name: 'Submit for approval' });
  await page.getByLabel(/New end date/).fill('2031-06-01');
  await expect(submit).toBeDisabled();
  await page.getByLabel(/New end date/).fill('2031-05-31');
  await page.getByLabel('Reason', { exact: true }).fill('SYN: in school');
  await expect(submit).toBeEnabled();
  await expectAccessible(page);
  await submit.click();
  await expect(page.getByText('The extension was sent for supervisor approval.')).toBeVisible();
  expect(sent).toMatchObject({ extendTo: '2031-05-31', reason: 'SYN: in school' });
});

test('the supervisor approves or denies with a reason; the rail shows the change waiting', async ({
  page,
}) => {
  await setup(
    page,
    view({
      canWork: false,
      changes: [change({ approval: { id: 'SYN-ap-279', version: 1 } })],
      blockedReason: 'A change to this agreement is waiting for the supervisor; wait for the decision first.',
      rail: {
        extendedTo: null,
        originalEndOn: null,
        lastSwitchOn: null,
        pending: {
          id: 'SYN-chg-1',
          kind: 'switch-payee',
          effectiveOn: '2026-11-12',
          extendTo: null,
          submittedAt: '2026-11-12T15:00:00Z',
        },
      },
    }),
  );
  let decision: Record<string, unknown> | null = null;
  await page.route('**/api/v1/work/approvals/SYN-ap-279/decide', (route) => {
    decision = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({ status: 201, json: {} });
  });
  await page.goto(AT);
  const grid = page.getByRole('table', { name: 'Change requests' });
  for (const h of ['Change', 'Effective date', 'Details', 'Reason', 'Status'])
    await expect(grid.getByRole('columnheader', { name: h })).toBeVisible();
  await expect(grid.getByText('From SYN Kin Home Alder to SYN Kin Home Birch')).toBeVisible();
  await expect(grid.getByText('Death of the primary guardian or adoptive parent')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Approval status: Review/ })).toBeVisible();
  await expect(page.getByText(/Approving ends the current rate period on Nov 12, 2026/)).toBeVisible();
  await page.getByLabel('Denied').check();
  const submit = page.getByRole('button', { name: 'Submit', exact: true });
  await expect(submit).toBeDisabled();
  await page.getByLabel('Reason for the denial').fill('SYN: death certificate not on file');
  await openRail(page);
  const rail = page.getByRole('complementary').getByRole('region', { name: 'Agreement changes' });
  await expect(rail.getByText('Switch from Nov 12, 2026 · Review')).toBeVisible();
  await expectAccessible(page);
  await submit.click();
  await expect(page.getByText('Change denied.')).toBeVisible();
  expect(decision).toMatchObject({ decision: 'return', note: 'SYN: death certificate not on file' });
});

test('after an approved switch: the next-step notice and the extended end in the rail', async ({ page }) => {
  await setup(
    page,
    view(
      {
        changes: [
          change({ status: 'approved', ratePeriodId: 'SYN-rate-1', decidedAt: '2026-11-12T16:00:00Z' }),
          change({
            id: 'SYN-chg-2',
            kind: 'extension',
            status: 'approved',
            effectiveOn: '2028-06-02',
            from: null,
            to: null,
            extendTo: '2031-05-31',
            reason: 'SYN: in school',
            notes: null,
          }),
        ],
        nextRate: { beginOn: '2026-11-13', provider: P2 },
        rail: {
          extendedTo: '2031-05-31',
          originalEndOn: '2028-06-01',
          lastSwitchOn: '2026-11-12',
          pending: null,
        },
      },
      { primary: P2, secondary: P1, endOn: '2031-05-31', extendedTo: '2031-05-31' },
    ),
  );
  await page.goto(AT);
  await expect(page.getByText('Next step: add a rate period for the new primary guardian')).toBeVisible();
  await expect(
    page.getByText(
      /Add a new rate period for SYN Kin Home Birch \(provider ID SYN-PRV-2792\) from Nov 13, 2026/,
    ),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the subsidy rates' })).toHaveAttribute(
    'href',
    `/app/casework/cases/${CASE_ID}/guardianship/${GID}/subsidy-rate`,
  );
  await expect(page.getByText('Extended from')).toBeVisible();
  await openRail(page);
  const rail = page.getByRole('complementary').getByRole('region', { name: 'Agreement changes' });
  await expect(rail.getByText('Extended to')).toBeVisible();
  await expect(rail.getByText('Was Jun 1, 2028')).toBeVisible();
  await expect(rail.getByText('Primary switched')).toBeVisible();
  await expectAccessible(page);
});

test('the inbox deep link opens the Agreement step', async ({ page }) => {
  await setup(page, view());
  await page.route('**/api/v1/finance/subsidy-changes/SYN-chg-1', (route) =>
    route.fulfill({
      json: {
        id: 'SYN-chg-1',
        agreementId: AGREEMENT,
        caseId: CASE_ID,
        childPersonId: PERSONS.child.id,
        program: 'guardianship',
      },
    }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}/subsidy-changes/SYN-chg-1`);
  await expect(page).toHaveURL(new RegExp(`/guardianship/${GID}/agreement$`));
  await expect(page.getByRole('heading', { name: 'Agreement changes', level: 3 })).toBeVisible();
});
