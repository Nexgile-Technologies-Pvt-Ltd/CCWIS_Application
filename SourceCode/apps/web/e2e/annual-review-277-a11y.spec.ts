import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSONS } from './fixtures-cps-ir';
import { GUARDIANSHIP_PLANNING, GUARDIANSHIP_STEPS } from './fixtures-adoption';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 277 (GAP3-22, GAP4-37…4-41): the Guardianship planning "Annual review" step: the Reviews
 * grid (review date, approval status, action), "+ Annual review" with the review date defaulted to
 * the rate end, the ten Yes/No questions, Completed, the sign dates and Submit for approval (greyed
 * until complete), the supervisor's Approved / Denied with a reason, the approved review view only,
 * the rail (next review due, last review, waiting for approval) and the inbox deep link. Zero WCAG
 * 2.2 AA violations. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const GID = GUARDIANSHIP_PLANNING.id;
const STEP = `/app/casework/cases/${CASE_ID}/guardianship/${GID}/annual-review`;
const AGREEMENT = 'SYN-agr-277';
const yesNo = [
  { key: 'yes', label: 'Yes' },
  { key: 'no', label: 'No' },
];
const QUESTIONS = [
  'Guardian is legally responsible for child?',
  'Guardian provides financial support for child.',
  'Child currently resides with guardian (or primary residence if away at school).',
  'Child is currently attending school.',
  'Is the required document for education and/or healthcare provided?',
  'Will the child reach 18th birthday during the next 12 months?',
  'Child has a mental or physical disability warranting continuation of assistance?',
  'Child is enrolled in educational or vocational training program?',
  'Child is participating in a program or activity that removes barriers to employment?',
  'Indicate that the form is complete.',
].map((label, i) => ({ key: `q${i + 1}`, label, options: yesNo }));
const ALL_YES = Object.fromEntries(QUESTIONS.map((q) => [q.key, 'yes']));

const review = (o: Record<string, unknown>) => ({
  id: 'SYN-rev-1',
  version: 2,
  status: 'approved',
  reviewOn: '2027-01-28',
  formKey: 'finance.gap-annual-review',
  formVersion: 1,
  questions: QUESTIONS,
  answers: ALL_YES,
  completed: true,
  signer1SignedOn: '2026-12-05',
  signer2SignedOn: null,
  directorSignedOn: '2026-12-05',
  signatures: {},
  decisionNote: null,
  submittedAt: '2026-12-05T17:47:00Z',
  decidedAt: '2026-12-06T15:00:00Z',
  missing: [],
  approval: null,
  ...o,
});

const view = (reviews: unknown[], extra: Record<string, unknown> = {}) => ({
  caseId: CASE_ID,
  caseNumber: 'SC-26-00042',
  childPersonId: PERSONS.child.id,
  program: 'guardianship',
  canWork: true,
  form: { key: 'finance.gap-annual-review', version: 1, questions: QUESTIONS },
  agreement: { id: AGREEMENT, status: 'approved', startOn: '2026-01-29', endOn: '2042-03-03' },
  reviews,
  defaults: { reviewOn: '2027-01-28' },
  addBlockedReason: null,
  rail: {
    nextDueOn: '2027-01-29',
    overdue: false,
    last: null,
    pending: null,
  },
  ...extra,
});

/** The steps with the subsidy rate approved: the annual review step is open. */
const STEPS = {
  ...GUARDIANSHIP_STEPS,
  caseId: CASE_ID,
  steps: GUARDIANSHIP_STEPS.steps.map((s) =>
    s.key === 'closing'
      ? { ...s, status: 'saved' }
      : s.key === 'subsidy-rate'
        ? { ...s, status: 'approved', available: true, locked: false, lockedReason: null }
        : s.key === 'annual-review'
          ? { ...s, status: 'not-started', available: true, locked: false, lockedReason: null }
          : s,
  ),
};

async function setup(page: Page, reviews: unknown) {
  await mockApi(page);
  await page.route(`**/api/v1/casework/guardianships/${GID}/steps`, (route) =>
    route.fulfill({ json: STEPS }),
  );
  await page.route(new RegExp(`/api/v1/finance/cases/${CASE_ID}/subsidy-reviews`), (route) =>
    route.fulfill({ json: reviews }),
  );
}

async function openRail(page: Page) {
  const toggle = page.getByRole('button', { name: 'Show guardianship at a glance' });
  if (await toggle.isVisible()) await toggle.click();
}

test('the Reviews grid, + Annual review and the rail (GAP3-22, GAP4-37)', async ({ page }) => {
  await setup(
    page,
    view([], { rail: { nextDueOn: '2027-01-29', overdue: false, last: null, pending: null } }),
  );
  await page.goto(STEP);
  await expect(page.getByRole('heading', { name: '6. Annual review', level: 2 })).toBeVisible();
  const grid = page.getByRole('table', { name: 'Annual reviews' });
  await expect(grid.getByRole('columnheader', { name: 'Review date' })).toBeVisible();
  await expect(grid.getByRole('columnheader', { name: 'Approval status' })).toBeVisible();
  await expect(grid.getByText('No annual reviews yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Annual review', exact: true })).toBeEnabled();
  await openRail(page);
  const rail = page.getByRole('complementary').getByRole('region', { name: 'Annual review' });
  await expect(rail.getByText('Next review due')).toBeVisible();
  await expectAccessible(page);
});

test('the form asks the ten questions and sends for supervisor approval (GAP4-38)', async ({ page }) => {
  await setup(page, view([]));
  let sent: Record<string, unknown> | null = null;
  await page.route(`**/api/v1/finance/subsidy-agreements/${AGREEMENT}/reviews`, (route) => {
    sent = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({ status: 201, json: { id: 'SYN-rev-2', version: 1 } });
  });
  let submitted = false;
  await page.route('**/api/v1/finance/subsidy-reviews/SYN-rev-2/transitions/submit', (route) => {
    submitted = true;
    return route.fulfill({ status: 201, json: {} });
  });
  await page.goto(STEP);
  await page.getByRole('button', { name: 'Annual review', exact: true }).click();
  await expect(page.getByLabel('Review date')).toHaveValue('2027-01-28');
  const submit = page.getByRole('button', { name: 'Submit for approval' });
  await expect(submit).toBeDisabled();
  for (const q of QUESTIONS) await page.getByRole('group', { name: q.label }).getByLabel('Yes').check();
  await page.getByLabel('Completed').check();
  await page.getByLabel('Primary caregiver sign date').fill('2026-12-05');
  await page.getByLabel('Director sign date').fill('2026-12-05');
  await expect(submit).toBeEnabled();
  await expectAccessible(page);
  await submit.click();
  await expect(page.getByText('Annual review submitted for supervisor approval.')).toBeVisible();
  expect(sent).toMatchObject({
    reviewOn: '2027-01-28',
    completed: true,
    answers: ALL_YES,
    signer1SignedOn: '2026-12-05',
    directorSignedOn: '2026-12-05',
  });
  expect(submitted).toBe(true);
});

test('the supervisor reviews, and approves or denies with a reason (GAP4-39, GAP4-40)', async ({ page }) => {
  await setup(
    page,
    view([review({ status: 'review', approval: { id: 'SYN-ap-277', version: 1 } })], {
      canWork: false,
      rail: {
        nextDueOn: '2027-01-29',
        overdue: false,
        last: null,
        pending: {
          id: 'SYN-rev-1',
          reviewOn: '2027-01-28',
          status: 'review',
          submittedAt: '2026-12-05T17:47:00Z',
        },
      },
    }),
  );
  let decision: Record<string, unknown> | null = null;
  await page.route('**/api/v1/work/approvals/SYN-ap-277/decide', (route) => {
    decision = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({ status: 201, json: {} });
  });
  await page.goto(STEP);
  await expect(page.getByRole('button', { name: 'Annual review', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^Review the annual review of/ }).click();
  await expect(page.getByText('Guardian is legally responsible for child?')).toBeVisible();
  await page.getByLabel('Denied').check();
  const submit = page.getByRole('button', { name: 'Submit', exact: true });
  await expect(submit).toBeDisabled();
  await page.getByLabel('Reason for the denial').fill('SYN: the director date is missing');
  await expectAccessible(page);
  await page.getByLabel('Approved').check();
  await submit.click();
  await expect(page.getByText('Annual review approved successfully.')).toBeVisible();
  expect(decision).toMatchObject({ decision: 'approve' });
});

test('an approved review is view only (GAP4-41)', async ({ page }) => {
  await setup(
    page,
    view([review({})], {
      rail: {
        nextDueOn: '2028-01-29',
        overdue: false,
        last: { reviewOn: '2027-01-28', status: 'approved', decidedAt: '2026-12-06T15:00:00Z' },
        pending: null,
      },
    }),
  );
  await page.goto(STEP);
  const grid = page.getByRole('table', { name: 'Annual reviews' });
  await expect(grid.getByText('Approved', { exact: true })).toBeVisible();
  await expect(grid.getByRole('button', { name: /^Edit/ })).toHaveCount(0);
  await grid.getByRole('button', { name: /^View the annual review of/ }).click();
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toHaveCount(0);
  await expect(page.getByText('Indicate that the form is complete.')).toBeVisible();
  await openRail(page);
  const rail = page.getByRole('complementary').getByRole('region', { name: 'Annual review' });
  await expect(rail.getByText('Last review')).toBeVisible();
  await expectAccessible(page);
});

test('the inbox deep link opens the annual review step (GAP4-39)', async ({ page }) => {
  await setup(page, view([]));
  await page.route('**/api/v1/finance/subsidy-reviews/SYN-rev-1', (route) =>
    route.fulfill({
      json: {
        id: 'SYN-rev-1',
        agreementId: AGREEMENT,
        caseId: CASE_ID,
        childPersonId: PERSONS.child.id,
        program: 'guardianship',
      },
    }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}/annual-reviews/SYN-rev-1`);
  await expect(page).toHaveURL(new RegExp(`/guardianship/${GID}/annual-review$`));
  await expect(page.getByRole('heading', { name: '6. Annual review', level: 2 })).toBeVisible();
});
