import { expect, type Page, test } from '@playwright/test';
import { CASE } from './fixtures-cps-ir';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 152 (video fidelity, CJAMS CPS-IR case tabs, v1 f0081, f0082, f0144, f1756): the tabs in
 * the CJAMS order with Screening tool (the intake's tool, read-only), Assignments (the CJAMS grid),
 * Child removal, Court and Services (the connected service case's records), and the Removal and
 * Placement links on the person cards. Zero WCAG 2.1 AA violations. Synthetic fixtures only.
 */
const CONNECTED = {
  ...CASE,
  connectedServiceCase: {
    id: SERVICE_CASE_IN_CARE.id,
    caseNumber: SERVICE_CASE_IN_CARE.caseNumber,
    status: 'open',
  },
};
const PENDING = {
  ...CASE,
  requests: [
    {
      id: 'syn-rq-1',
      kind: 'service-connection',
      status: 'submitted',
      reasonCode: null,
      note: 'SYN: removal likely.',
      createdAt: CASE.startedAt,
    },
  ],
};

async function serve(page: Page, body: unknown): Promise<void> {
  await page.route(`**/api/v1/investigation/cases/${CASE.id}`, (route) => route.fulfill({ json: body }));
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('the CPS case tabs follow the CJAMS order', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  // Increment 200: grouped (Overview, Investigation, Actions, Close); the owner lists Services first.
  const tabs = page.getByRole('tablist', { name: 'Record sections' }).getByRole('tab').locator('.label');
  await expect(tabs).toHaveText([
    'Summary',
    'Household',
    'Contacts and visits',
    'Screening tool',
    'Maltreatment allegation',
    'Allegations and findings',
    'Assignments',
    'Assessments',
    'Child removal',
    'Court',
    'Services',
    'Documents',
    'Completion',
    'Supervisor requests',
    'Appeal',
    'History',
  ]);
  // Product owner rule: the licensed instrument name is not a label.
  await expect(page.getByRole('tab', { name: /SDM/ })).toHaveCount(0);
});

test('Screening tool: the intake screening tool, read-only', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Screening tool', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Screening tool questions' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Save/ })).toHaveCount(0);
  await expectAccessible(page);
});

test('Assignments: the CJAMS columns, View shows the times and why it ended', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assignments', exact: true }).click();
  const grid = page.getByRole('region', { name: 'Assignments' }).getByRole('table');
  await expect(grid.getByRole('columnheader')).toHaveText([
    'Local Department',
    'Unit',
    'Assigned By',
    'Assigned To',
    'Responsibility',
    'Child',
    'Start Date',
    'End Date',
    'Action',
  ]);
  const row = grid.getByRole('row').filter({ hasText: 'SYN Case Worker' });
  await expect(row.getByRole('cell', { name: 'SYN County' })).toBeVisible();
  await expect(row.getByRole('cell', { name: 'SYN Family Team' })).toBeVisible();
  await expect(row.getByRole('cell', { name: 'SYN Case Supervisor' })).toBeVisible();
  await page.getByRole('button', { name: 'View the assignment of SYN Case Supervisor' }).click();
  await expect(grid.getByText(/reassigned/i)).toBeVisible();
  await expectAccessible(page);
  // The History tab keeps the decisions and the timeline.
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Assignments' })).toHaveCount(0);
});

test('Child removal without a connected service case: the worker asks for one', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Child removal', exact: true }).click();
  await expect(page.getByText('No service case is connected')).toBeVisible();
  await expectAccessible(page);
  // Increment 225 (OOH-D-1): it opens the Case Connect confirmation.
  await page.route(`**/api/v1/investigation/cases/${CASE.id}/case-connect`, (route) =>
    route.fulfill({
      json: { connected: null, request: null, unsafeAssessment: true, blocking: false, familyCases: [] },
    }),
  );
  await page.getByRole('button', { name: 'Request a service case connection' }).click();
  const dialog = page.getByRole('dialog', { name: 'Service Case - Connect' });
  await expect(dialog.getByRole('button', { name: 'Yes, send for approval' })).toBeEnabled();
});

test('Court and Services while the connection waits for the supervisor', async ({ page }) => {
  await serve(page, PENDING);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Court', exact: true }).click();
  await expect(page.getByText('waiting for your supervisor')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request a service case connection' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Services', exact: true }).click();
  await expect(page.getByText('No service case is connected')).toBeVisible();
  await expectAccessible(page);
});

test('Child removal, Court and Services show the connected service case', async ({ page }) => {
  test.slow();
  await serve(page, CONNECTED);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Child removal', exact: true }).click();
  await expect(page.getByRole('link', { name: SERVICE_CASE_IN_CARE.caseNumber, exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Removal and placement' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Court', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Court', exact: true }).last()).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Services', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Service plan' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Remove goal/ })).toHaveCount(0);
  await expectAccessible(page);
});

test('person cards: Removal history and Placement history open pop-ups (increment 213)', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Household', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Placement history of / }).first()).toBeVisible();
  await expectAccessible(page);
  // Increment 181, 213: the Quick Person History on the case (the log of the intake's cards).
  await page.getByRole('tab', { name: /^Quick person history/i }).click();
  await expect(page.getByRole('cell', { name: 'Quickcard' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: /^Active in household/i }).click();
  await page
    .getByRole('button', { name: /^Removal history of / })
    .first()
    .click();
  await expect(page.getByRole('dialog', { name: /Removal history/ })).toBeVisible();
});

test('video 1: Summary shows the system created date and the reporter title and extension; the allegation starts at the intake location', async ({
  page,
}) => {
  const summary = CASE.intakeSummary;
  await serve(page, {
    ...CASE,
    intakeSummary: {
      ...summary,
      createdAt: '2026-10-01T14:05:00Z',
      incidentLocation: 'SYN child residence',
      reporter: { ...summary.reporter, title: 'SYN school counsellor', phoneExt: '204' },
    },
  });
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Summary', exact: true }).click();
  await expect(page.getByRole('term').filter({ hasText: 'System created' })).toBeVisible();
  await expect(page.getByText('SYN school counsellor')).toBeVisible();
  await expect(page.getByText(/ext\. 204/)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Maltreatment allegation' }).click();
  await page.getByText('Record maltreatment').first().click();
  await expect(page.getByLabel('Incident Location').first()).toHaveValue('SYN child residence');
  await expectAccessible(page);
});

test('video 1 f0144: once met, the header Response names the first face-to-face date and time', async ({
  page,
}) => {
  await serve(page, {
    ...CASE,
    timers: CASE.timers.filter((t) => t.key !== 'face-to-face'),
    responseMetAt: '2026-10-02T15:30:00Z',
  });
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await expect(page.getByText(/^Met Oct \d+, \d+:\d{2}/).first()).toBeVisible();
  await expectAccessible(page);
});

test('video 1 f0081: the header names the worker responsibility and the head of household Person ID', async ({
  page,
}) => {
  await serve(page, {
    ...CASE,
    intakeSummary: { ...CASE.intakeSummary, headOfHouseholdPersonId: CASE.participants[1]!.personId },
  });
  await page.route('**/api/v1/config/code-tables/assignment-responsibility/values', (route) =>
    route.fulfill({ json: [{ key: 'primary', label: 'Family' }] }),
  );
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  const header = page.locator('ds-record-header');
  await expect(header.getByText('Responsibility', { exact: true })).toBeVisible();
  await expect(header.getByText('Family', { exact: true })).toBeVisible();
  await expect(header.getByText('Head of household Person ID')).toBeVisible();
  await expect(header.getByText('P-26-00002', { exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('video 1 f0266: the History decision grid shows Status, Recommendation and Role', async ({ page }) => {
  const row = (over: object) => ({
    id: 'syn-ap-1',
    kind: 'investigation.completion',
    title: `Case completion · ${CASE.caseNumber}`,
    recordId: CASE.id,
    submittedAt: '2026-10-20T15:00:00Z',
    submittedByName: 'SYN Case Worker',
    submittedByRoles: ['Caseworker'],
    assignedToName: 'SYN Case Supervisor',
    status: 'pending',
    decidedAt: null,
    decidedByName: null,
    note: null,
    details: { status: 'completed', recommendation: 'recommend-for-transfer', comments: 'SYN: ready.' },
    ...over,
  });
  await serve(page, { ...CASE, decisions: [row({})] });
  await page.route('**/api/v1/config/code-tables/cps-recommendation/values', (route) =>
    route.fulfill({ json: [{ key: 'recommend-for-transfer', label: 'Recommend for Transfer' }] }),
  );
  await page.route('**/api/v1/config/code-tables/cps-completion-status/values', (route) =>
    route.fulfill({ json: [{ key: 'completed', label: 'Completed' }] }),
  );
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  const grid = page.getByRole('table', { name: 'Decision history' });
  for (const h of ['Status', 'Recommendation', 'Role'])
    await expect(grid.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Recommend for Transfer' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Completed', exact: true })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Caseworker' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'SYN: ready.' })).toBeVisible();
  await expectAccessible(page);
});
