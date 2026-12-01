import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { SERVICE_CASE_OPEN, SERVICE_CASE_ROWS } from './fixtures-casework';
import { mockRole, roleSession } from './fixtures-home-252';
import { mockApi } from './mock-api';
import { showRail } from './rail';
import { pickSection } from './sub-sections';

/**
 * Increment 284 (ADP4-35…ADP4-39; GAP2-2, GAP4-23 panels): the adoption case created at break the
 * link — its tabs (Agreement documents with Subsidy agreement, Subsidy rates, Annual reviews,
 * Suspension of payments, Agreement changes, Subsidy downloads; Payments; Court), the right rail from
 * real data (agreement, pending approvals, current rate, next review) — and the caseworker's
 * Workspace: "My Adoption Cases" (child, start, planned end, next review, status) and the adoption
 * and guardianship notices. Zero WCAG 2.2 AA violations at every width. Synthetic data only.
 */
test.describe.configure({ timeout: 120_000 });

const CASE_ID = '0199c000-0000-7000-8000-0000000284c1';
const CHILD = {
  id: '0199c000-0000-7000-8000-0000000284p1',
  personNumber: 'SYN-P-2841',
  personNumberSeq: 2841,
  givenName: 'SYN Rowan',
  familyName: 'Cedarfield',
  birthDate: '2014-09-14',
  birthDateEstimated: false,
  sex: 'female',
  county: null,
};
const ADOPTION_CASE = {
  ...SERVICE_CASE_OPEN,
  id: CASE_ID,
  caseNumber: 'SVC-26-00284',
  caseLabel: 'Adoption case',
  programArea: 'adoption',
  subProgramArea: 'post-adoption',
  serviceStartOn: '2026-11-03',
  plannedEndOn: '2032-09-14',
  intakeSummary: null,
  members: [{ personId: CHILD.id, roles: ['child'], person: CHILD }],
  relationships: [],
  tabs: [
    'relationships',
    'contacts',
    'assessments',
    'plan',
    'services',
    'agreement-documents',
    'payments',
    'court',
    'signatures',
    'closure',
  ],
  removals: [],
};
const AGREEMENT = {
  id: 'SYN-adp-agr-284',
  version: 5,
  childPersonId: CHILD.id,
  status: 'approved',
  agreementType: 'state-adoption',
  startOn: '2026-11-03',
  endOn: '2032-09-14',
  underAppeal: false,
  offered: true,
  offerAcceptedOn: '2026-10-20',
  provider1: {
    id: 'SYN-prv-284',
    providerId: 'SYN-PRV-2841',
    name: 'SYN Adoptive Home Cedar',
    caregiver1: 'SYN Avery Cedarfield',
    caregiver2: null,
  },
  provider2: null,
  parent1: 'SYN Avery Cedarfield',
  parent2: null,
  provider2Id: null,
  singleParent: true,
  signer1SignedOn: '2026-10-01',
  signer2SignedOn: null,
  directorSignedOn: '2026-10-02',
  signatures: {},
  onlyIfSubsidyPaid: true,
  medicalOnly: false,
  comments: null,
  placedFrom: 'within-state',
  placedBy: 'title-iv-e-agency',
  iveDeterminationId: null,
  originCaseId: SERVICE_CASE_OPEN.id,
  submittedAt: '2026-10-02T15:00:00Z',
  submittedByName: 'SYN Worker Lee',
  decidedAt: '2026-10-03T15:00:00Z',
  decidedByName: 'SYN Supervisor',
  decisionNote: null,
  updatedAt: '2026-10-03T15:00:00Z',
  updatedByName: 'SYN Supervisor',
  checks: [],
  approval: null,
};
const LIST = {
  caseId: CASE_ID,
  childPersonId: CHILD.id,
  adoptionId: null,
  types: ['state-adoption'],
  canEdit: true,
  defaults: { startOn: '2026-11-12', endOn: '2032-09-14', provider: null },
  agreements: [AGREEMENT],
};
const AGR = { id: AGREEMENT.id, status: 'approved', startOn: '2026-11-03', endOn: '2032-09-14' };
const common = {
  caseId: CASE_ID,
  caseNumber: ADOPTION_CASE.caseNumber,
  childPersonId: CHILD.id,
  program: 'adoption',
};
const RATES = {
  ...common,
  canWork: true,
  agreement: { ...AGR, agreementType: 'state-adoption', providers: [] },
  periods: [],
  defaults: null,
  addBlockedReason: null,
  cap: null,
  rail: {
    current: {
      monthlyCents: 55000,
      dailyCents: 1808,
      beginOn: '2026-11-03',
      endOn: '2027-11-02',
      daysLeft: 355,
    },
    nextPeriodBy: null,
    pending: null,
  },
  parameters: { monthsPerYear: 12, daysPerYear: 365, rateMaxDays: 365, rateDefaultYears: 1 },
};
const REVIEWS = {
  ...common,
  canWork: true,
  form: { key: 'finance.adoption-annual-review', version: 1, questions: [] },
  agreement: AGR,
  reviews: [],
  defaults: null,
  addBlockedReason: null,
  rail: { nextDueOn: '2027-11-03', overdue: false, last: null, pending: null },
};
const SUSPENSIONS = {
  ...common,
  canWork: true,
  systemReason: 'Re-entry into care (system generated)',
  agreement: AGR,
  suspensions: [],
  addBlockedReason: null,
  rail: null,
};
const CHANGES = {
  ...common,
  canWork: true,
  redetermination: 'Every year',
  agreement: {
    ...AGR,
    originalEndOn: '2032-09-14',
    extendedTo: null,
    latestExtensionEnd: '2035-09-13',
    maxExtendedAge: 21,
    primary: { id: 'SYN-prv-284', providerId: 'SYN-PRV-2841', name: 'SYN Adoptive Home Cedar' },
    secondary: null,
    switchAllowed: false,
    switchBlockedReason: 'The second adoptive parent has no provider ID of their own.',
  },
  changes: [],
  blockedReason: null,
  nextRate: null,
  rail: null,
};
const PENDING = {
  items: [
    {
      kind: 'suspension',
      id: 'SYN-sus-284',
      on: '2026-11-20',
      sentAt: '2026-11-04T15:00:00Z',
      sub: 'suspensions',
    },
  ],
};

async function adoptionCase(page: Page): Promise<void> {
  await mockApi(page);
  const fin = `/api/v1/finance/cases/${CASE_ID}`;
  const routes: [string, unknown][] = [
    [`/api/v1/casework/cases/${CASE_ID}`, ADOPTION_CASE],
    [`${fin}/adoption-subsidy-agreements`, LIST],
    [`${fin}/subsidy-pending`, PENDING],
    [`${fin}/subsidy-rates`, RATES],
    [`${fin}/subsidy-reviews`, REVIEWS],
    [`${fin}/subsidy-suspensions`, SUSPENSIONS],
    [`${fin}/subsidy-changes`, CHANGES],
    [
      `${fin}/subsidy-payments`,
      {
        caseId: CASE_ID,
        caseNumber: ADOPTION_CASE.caseNumber,
        today: '2026-11-12',
        children: [],
        agreements: [],
        payments: [],
      },
    ],
  ];
  for (const [path, json] of routes)
    await page.route(new RegExp(path.replace(/\//g, '\\/') + '(\\?.*)?$'), (route) =>
      route.request().method() === 'GET' ? route.fulfill({ json }) : route.fallback(),
    );
}

test('the adoption case: Agreement documents with the moved agreement and its tabs', async ({ page }) => {
  await adoptionCase(page);
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await expect(page.getByText('Adoption case', { exact: true }).first()).toBeVisible();
  await pickSection(page, 'tab', { name: 'Agreement documents', exact: true });
  await expect(page.getByRole('heading', { name: 'Agreement documents', level: 2 })).toBeVisible();
  const menu = page.getByRole('tablist', { name: 'Agreement documents tabs' });
  for (const name of [
    'Subsidy agreement',
    'Subsidy rates',
    'Annual reviews',
    'Suspension of payments',
    'Agreement changes',
    'Subsidy downloads',
  ])
    await expect(menu.getByRole('tab', { name })).toHaveCount(1);
  // D11: the agreement moved with its data (type, adoptive parent, dates).
  await expect(page.getByText('SYN Rowan Cedarfield').first()).toBeVisible();
  await expect(page.getByText('SYN-PRV-2841').first()).toBeVisible();
  await expectAccessible(page);
  await pickSection(menu, 'tab', { name: 'Annual reviews' });
  await expect(page).toHaveURL(/sub=reviews/);
  await expectAccessible(page);
  await pickSection(menu, 'tab', { name: 'Agreement changes' });
  await expect(page.getByText('SYN-PRV-2841').first()).toBeVisible();
  await expectAccessible(page);
});

test('the adoption case rail and its links, and the Payments tab', async ({ page }) => {
  await adoptionCase(page);
  await page.goto(`/app/casework/cases/${CASE_ID}?tab=agreement-documents&sub=rates`);
  await showRail(page, 'Case at a glance');
  const rail = page.getByRole('complementary', { name: 'Case at a glance' });
  await expect(rail.getByRole('heading', { name: 'Adoption subsidy agreement' })).toBeVisible();
  await expect(rail.getByRole('heading', { name: 'Pending approvals' })).toBeVisible();
  await expect(rail.getByRole('link', { name: /Suspension of payments/ })).toBeVisible();
  await expect(rail.getByRole('heading', { name: 'Subsidy rate' })).toBeVisible();
  await expect(rail.getByRole('heading', { name: 'Annual review' })).toBeVisible();
  await expectAccessible(page);
  await rail.getByRole('link', { name: /Suspension of payments/ }).click();
  await expect(page).toHaveURL(/tab=agreement-documents&sub=suspensions/);
  await pickSection(page, 'tab', { name: 'Payments', exact: true });
  await expect(page.getByText('No subsidy payments for this case yet.')).toBeVisible();
  await expectAccessible(page);
});

test('the caseworker Workspace: My Adoption Cases and the adoption and guardianship notices', async ({
  page,
}) => {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await mockRole(page, 'caseworker');
  const session = roleSession('caseworker');
  await page.route('**/api/v1/platform/session', (route) =>
    route.fulfill({
      json: {
        ...session,
        permissions: { ...(session['permissions'] as object), 'finance.agreement.read': 'read' },
      },
    }),
  );
  await page.route(/\/api\/v1\/casework\/cases(\?.*)?$/, (route) =>
    route.fulfill({
      json: [
        ...SERVICE_CASE_ROWS,
        {
          id: CASE_ID,
          caseNumber: ADOPTION_CASE.caseNumber,
          status: 'open',
          programArea: 'adoption',
          caseType: 'adoption',
          worker: 'SYN Case Worker',
          supervisor: 'SYN Case Supervisor',
          openedAt: '2026-11-04T15:00:00Z',
          focus: 'SYN Rowan C.',
          nextDue: null,
          serviceStartOn: '2026-11-03',
          plannedEndOn: '2032-09-14',
          childName: 'SYN Rowan Cedarfield',
        },
      ],
    }),
  );
  await page.route('**/api/v1/finance/subsidy-notices*', (route) =>
    route.fulfill({
      json: {
        today: '2026-11-05',
        days: 30,
        defaultDays: 30,
        notices: [
          {
            kind: 'rate-ending',
            agreementId: AGREEMENT.id,
            caseId: CASE_ID,
            caseNumber: ADOPTION_CASE.caseNumber,
            childPersonId: CHILD.id,
            childName: 'SYN Rowan Cedarfield',
            childNumber: 'SYN-P-2841',
            program: 'adoption',
            on: '2026-11-30',
            overdue: false,
          },
        ],
        nextReviews: [{ caseId: CASE_ID, childPersonId: CHILD.id, dueOn: '2027-11-03' }],
      },
    }),
  );
  await page.goto('/app/home');
  await expect(
    page.getByRole('heading', { name: 'Adoption and guardianship notices', level: 2 }),
  ).toBeVisible({
    timeout: 20_000,
  });
  const grid = page.getByRole('table', { name: 'Adoption and guardianship notices' });
  await expect(grid.getByRole('cell', { name: 'Subsidy rate period ends' })).toBeVisible();
  await expect(grid.getByRole('link', { name: ADOPTION_CASE.caseNumber })).toBeVisible();
  await expect(page.getByRole('combobox', { name: /Show the next/ })).toHaveValue('30');
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'My Cases' }).click();
  const lists = page.getByRole('group', { name: 'Which case list' });
  await lists.getByRole('button', { name: /My Adoption Cases \(1\)/ }).click();
  const adp = page.getByRole('region', { name: /^My Adoption Cases/ });
  for (const name of [
    'Case number',
    'Child name',
    'Start date',
    'Planned end date',
    'Next annual review',
    'Status',
  ])
    await expect(adp.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(adp.getByRole('cell', { name: 'SYN Rowan Cedarfield' })).toBeVisible();
  await expect(adp.getByRole('cell', { name: 'In progress' })).toBeVisible();
  await expectAccessible(page);
});

test('the Cases menu: Adoption cases lists only the adoption cases', async ({ page }) => {
  await mockRole(page, 'caseworker');
  await page.route(/\/api\/v1\/casework\/cases(\?.*)?$/, (route) =>
    route.fulfill({
      json: [
        ...SERVICE_CASE_ROWS,
        {
          id: CASE_ID,
          caseNumber: ADOPTION_CASE.caseNumber,
          status: 'open',
          programArea: 'adoption',
          caseType: 'adoption',
          worker: 'SYN Case Worker',
          supervisor: 'SYN Case Supervisor',
          openedAt: '2026-11-04T15:00:00Z',
          focus: 'SYN Rowan C.',
          nextDue: null,
        },
      ],
    }),
  );
  await page.goto('/app/casework/adoption');
  await expect(page.getByRole('heading', { level: 1, name: 'Adoption cases' })).toBeVisible();
  await expect(page.getByRole('link', { name: ADOPTION_CASE.caseNumber })).toBeVisible();
  for (const row of SERVICE_CASE_ROWS)
    await expect(page.getByRole('link', { name: row.caseNumber })).toHaveCount(0);
  await expectAccessible(page);
});
