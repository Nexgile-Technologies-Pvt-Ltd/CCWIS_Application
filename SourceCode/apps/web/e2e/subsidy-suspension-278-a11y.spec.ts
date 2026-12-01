import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSONS } from './fixtures-cps-ir';
import { GUARDIANSHIP_PLANNING, GUARDIANSHIP_STEPS } from './fixtures-adoption';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 278 (GAP4-7…4-12, GAP4-25, GAP4-33…4-36): the Guardianship planning "Suspension" step:
 * the grid (reason, start, end, notes, status, Edit), the system suspension changed to the placement
 * date and sent for approval (SUBMIT FOR APPROVAL enabled after a change), the supervisor's Approved /
 * Denied with a reason, an ended approved suspension without Edit and the empty form for a new one,
 * the rail (payments paused, waiting for approval) and the inbox deep link. Zero WCAG 2.2 AA
 * violations. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const GID = GUARDIANSHIP_PLANNING.id;
const STEP = `/app/casework/cases/${CASE_ID}/guardianship/${GID}/suspension`;
const AGREEMENT = 'SYN-agr-278';
const SYSTEM = 'child-entered-out-of-home-care';
const REASONS = [
  { key: SYSTEM, label: 'Child entered out-of-home placement (system generated)' },
  { key: 'child-left-caregiver-home', label: 'The child no longer lives with the caregiver' },
  { key: 'caregiver-request', label: 'The caregiver asked to suspend payments' },
  { key: 'other', label: 'Other' },
];

const suspension = (o: Record<string, unknown>) => ({
  id: 'SYN-sus-1',
  version: 1,
  status: 'approved',
  source: 'system',
  reason: SYSTEM,
  fromOn: '2026-12-03',
  toOn: null,
  approvedFromOn: '2026-12-03',
  approvedToOn: null,
  notes: 'System generated suspension',
  change: false,
  editable: true,
  decisionNote: null,
  submittedAt: null,
  decidedAt: '2026-11-03T15:00:00Z',
  approval: null,
  ...o,
});

const view = (suspensions: unknown[], extra: Record<string, unknown> = {}) => ({
  caseId: CASE_ID,
  caseNumber: 'SC-26-00042',
  childPersonId: PERSONS.child.id,
  program: 'guardianship',
  canWork: true,
  systemReason: SYSTEM,
  agreement: { id: AGREEMENT, status: 'approved', startOn: '2026-01-29', endOn: '2042-03-03' },
  suspensions,
  addBlockedReason: null,
  rail: { active: null, upcoming: { id: 'SYN-sus-1', fromOn: '2026-12-03' }, pending: null },
  ...extra,
});

/** The steps with the subsidy rate approved: the suspension step is open. */
const STEPS = {
  ...GUARDIANSHIP_STEPS,
  caseId: CASE_ID,
  steps: GUARDIANSHIP_STEPS.steps.map((s) =>
    s.key === 'closing'
      ? { ...s, status: 'saved' }
      : s.key === 'subsidy-rate' || s.key === 'suspension'
        ? { ...s, status: 'approved', available: true, locked: false, lockedReason: null }
        : s,
  ),
};

async function setup(page: Page, data: unknown) {
  await mockApi(page);
  await page.route(`**/api/v1/casework/guardianships/${GID}/steps`, (route) =>
    route.fulfill({ json: STEPS }),
  );
  await page.route('**/api/v1/config/code-tables/subsidy-suspension-reason/values', (route) =>
    route.fulfill({ json: REASONS }),
  );
  await page.route(new RegExp(`/api/v1/finance/cases/${CASE_ID}/subsidy-suspensions`), (route) =>
    route.fulfill({ json: data }),
  );
}

async function openRail(page: Page) {
  const toggle = page.getByRole('button', { name: 'Show guardianship at a glance' });
  if (await toggle.isVisible()) await toggle.click();
}

test('the system suspension in the grid, the empty form and the rail (GAP4-7)', async ({ page }) => {
  await setup(page, view([suspension({})]));
  await page.goto(STEP);
  await expect(page.getByRole('heading', { name: '7. Suspension', level: 2 })).toBeVisible();
  const grid = page.getByRole('table', { name: 'Suspension' });
  for (const h of ['Reason', 'Start date', 'End date', 'Notes', 'Status', 'Action'])
    await expect(grid.getByRole('columnheader', { name: h })).toBeVisible();
  await expect(
    grid.getByRole('cell', { name: 'Child entered out-of-home placement (system generated)' }),
  ).toBeVisible();
  await expect(grid.getByText('Approved', { exact: true })).toBeVisible();
  await expect(grid.getByRole('button', { name: /Edit the suspension from/ })).toBeVisible();
  // The empty form for a new suspension: the system reason is not offered.
  const reason = page.getByLabel(/Suspension reason/);
  await expect(reason.locator('option')).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
  await openRail(page);
  const rail = page.getByRole('complementary').getByRole('region', { name: 'Suspension' });
  await expect(rail.getByText(/From /)).toBeVisible();
  await expectAccessible(page);
});

test('EDIT moves the start to the placement date and submits it (GAP4-8, GAP4-9)', async ({ page }) => {
  await setup(page, view([suspension({})]));
  let sent: Record<string, unknown> | null = null;
  let ifMatch = '';
  await page.route('**/api/v1/finance/subsidy-suspensions/SYN-sus-1', (route) => {
    sent = route.request().postDataJSON() as Record<string, unknown>;
    ifMatch = route.request().headers()['if-match'] ?? '';
    return route.fulfill({ json: { id: 'SYN-sus-1', version: 2 } });
  });
  await page.goto(STEP);
  await page.getByRole('button', { name: /Edit the suspension from/ }).click();
  await expect(page.getByLabel(/Suspension reason/)).toHaveValue(
    'Child entered out-of-home placement (system generated)',
  );
  await expect(page.getByLabel('Notes')).toHaveValue('System generated suspension');
  const submit = page.getByRole('button', { name: 'Submit for approval' });
  await expect(submit).toBeDisabled();
  await page.getByLabel(/Start date/).fill('2026-11-03');
  await expect(submit).toBeEnabled();
  await expectAccessible(page);
  await submit.click();
  await expect(page.getByText('Suspension details submitted for supervisor approval.')).toBeVisible();
  expect(sent).toMatchObject({ reason: SYSTEM, fromOn: '2026-11-03', toOn: null });
  expect(ifMatch).toBe('1');
});

test('the supervisor approves or denies with a reason (GAP4-12, GAP4-35)', async ({ page }) => {
  await setup(
    page,
    view(
      [
        suspension({
          status: 'review',
          fromOn: '2026-11-03',
          change: true,
          editable: false,
          approval: { id: 'SYN-ap-278', version: 1 },
        }),
      ],
      {
        canWork: false,
        rail: {
          active: null,
          upcoming: { id: 'SYN-sus-1', fromOn: '2026-12-03' },
          pending: { id: 'SYN-sus-1', fromOn: '2026-11-03', toOn: null, change: true, submittedAt: null },
        },
      },
    ),
  );
  let decision: Record<string, unknown> | null = null;
  await page.route('**/api/v1/work/approvals/SYN-ap-278/decide', (route) => {
    decision = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({ status: 201, json: {} });
  });
  await page.goto(STEP);
  await expect(page.getByRole('heading', { name: /Approval status: Review \(change\)/ })).toBeVisible();
  await expect(page.getByText('In force: Dec 3, 2026')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toHaveCount(0);
  await page.getByLabel('Denied').check();
  const submit = page.getByRole('button', { name: 'Submit', exact: true });
  await expect(submit).toBeDisabled();
  await page.getByLabel('Reason for the denial').fill('SYN: confirm the placement date');
  await expectAccessible(page);
  await submit.click();
  await expect(page.getByText('Suspension denied.')).toBeVisible();
  expect(decision).toMatchObject({ decision: 'return', note: 'SYN: confirm the placement date' });
});

test('an ended, approved suspension has no Edit; payments paused in the rail (GAP4-36)', async ({ page }) => {
  await setup(
    page,
    view(
      [
        suspension({
          fromOn: '2026-11-03',
          toOn: '2026-11-10',
          approvedFromOn: '2026-11-03',
          approvedToOn: '2026-11-10',
          editable: false,
        }),
        suspension({
          id: 'SYN-sus-2',
          source: 'worker',
          reason: 'caregiver-request',
          fromOn: '2026-11-11',
          approvedFromOn: '2026-11-11',
          notes: 'SYN: family travel',
        }),
      ],
      {
        rail: {
          active: { id: 'SYN-sus-2', fromOn: '2026-11-11', toOn: null, days: 2 },
          upcoming: null,
          pending: null,
        },
      },
    ),
  );
  await page.goto(STEP);
  const grid = page.getByRole('table', { name: 'Suspension' });
  await expect(grid.getByRole('button', { name: /Edit the suspension from/ })).toHaveCount(1);
  await expect(grid.getByRole('cell', { name: 'Nov 10, 2026' })).toBeVisible();
  await openRail(page);
  const rail = page.getByRole('complementary').getByRole('region', { name: 'Suspension' });
  await expect(rail.getByText('Payments paused')).toBeVisible();
  await expect(rail.getByText('2 days')).toBeVisible();
  await expectAccessible(page);
});

test('the inbox deep link opens the suspension step (GAP4-11)', async ({ page }) => {
  await setup(page, view([suspension({})]));
  await page.route('**/api/v1/finance/subsidy-suspensions/SYN-sus-1', (route) =>
    route.fulfill({
      json: {
        id: 'SYN-sus-1',
        agreementId: AGREEMENT,
        caseId: CASE_ID,
        childPersonId: PERSONS.child.id,
        program: 'guardianship',
      },
    }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}/subsidy-suspensions/SYN-sus-1`);
  await expect(page).toHaveURL(new RegExp(`/guardianship/${GID}/suspension$`));
  await expect(page.getByRole('heading', { name: '7. Suspension', level: 2 })).toBeVisible();
});

test('the placement overlap link opens the child’s suspension step (GAP4-4)', async ({ page }) => {
  await setup(page, view([suspension({})]));
  await page.goto(`/app/casework/cases/${CASE_ID}/subsidy-suspensions?child=${PERSONS.child.id}`);
  await expect(page).toHaveURL(new RegExp(`/guardianship/${GID}/suspension$`));
  await expect(page.getByRole('heading', { name: '7. Suspension', level: 2 })).toBeVisible();
});
