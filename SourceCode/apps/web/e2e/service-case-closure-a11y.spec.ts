import { expect, type Page, test } from '@playwright/test';
import {
  APPROVALS_156,
  CASE_156_CLOSED,
  CASE_156_OPEN,
  CASE_156_REVIEW,
  CLOSURE_STATUS_CODES,
  STAFF,
} from './fixtures-closure';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 156 (CJAMS In-Home Services video, v3 35m40s–46m24s): the Service Agreement grid and
 * form, the DECISION tab (Status/Decision, the Case Closure Checklist, the supervisor's Approve /
 * Denied, RE-OPEN CASE), the case header workers and the approval inbox columns. Zero WCAG 2.1 AA
 * violations at desktop and 390 px.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
  // Registered after mockApi, so these answer first.
  const fixed: Record<string, unknown> = {
    [`/casework/cases/${CASE_156_OPEN.id}`]: CASE_156_OPEN,
    [`/casework/cases/${CASE_156_REVIEW.id}`]: CASE_156_REVIEW,
    [`/casework/cases/${CASE_156_CLOSED.id}`]: CASE_156_CLOSED,
    '/config/code-tables/closure-status/values': CLOSURE_STATUS_CODES,
    '/users': STAFF,
    '/work/approvals': APPROVALS_156,
  };
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    return path in fixed ? route.fulfill({ json: fixed[path] }) : route.fallback();
  });
});

const open = (page: Page, id: string) => page.goto(`/app/casework/cases/${id}`);

test('the service agreement grid, its view and the CJAMS form', async ({ page }) => {
  await open(page, CASE_156_OPEN.id);
  // Header: Status / Decision, the child worker and the reviewer (CJAMS v3 35m40s).
  await expect(page.getByText('Open / In progress')).toBeVisible();
  // Increment 192: the case team in the right rail names the child worker too; check the header.
  await expect(page.getByRole('region', { name: /^Case SVC-/ }).getByText('SYN Child Worker')).toBeVisible();
  await page.getByRole('tab', { name: 'Service agreement' }).click();
  const grid = page.getByRole('table', { name: 'Service agreements' });
  for (const h of ['Agreement date', 'Sign obtained', 'Approval status', 'Approved date', 'Action'])
    await expect(grid.getByRole('columnheader', { name: h })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Approved' })).toBeVisible();
  await page.getByRole('button', { name: /^View the agreement of/ }).click();
  await expect(page.getByText('SYN Case Associate')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Download the agreement of/ })).toBeVisible();
  await page.getByRole('button', { name: 'Add agreement' }).click();
  await expect(page.getByRole('group', { name: /^Family member/ })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Collateral' })).toBeVisible();
  await expect(page.getByLabel('Select case associate')).toContainText('SYN Case Associate');
  await expect(page.getByLabel(/^Select supervisor/)).toHaveValue('syn-user-0002');
  await expect(page.getByRole('button', { name: 'Send for approval' })).toBeEnabled();
  await expectAccessible(page);
});

test('Add agreement before the supervisors arrive: the case supervisor is chosen when they do', async ({
  page,
}) => {
  // Increment 182 (re-walk): hold the approvers list until the form is open.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const approvers = (url: URL) =>
    url.pathname.endsWith('/api/v1/users') && url.searchParams.get('capability') === 'casework.case.approve';
  await page.route(approvers, async (route) => {
    await held;
    return route.fulfill({ json: STAFF });
  });
  await open(page, CASE_156_OPEN.id);
  await page.getByRole('tab', { name: 'Service agreement' }).click();
  await page.getByRole('button', { name: 'Add agreement' }).click();
  const send = page.getByRole('button', { name: 'Send for approval' });
  await expect(page.getByLabel(/^Select supervisor/)).toHaveValue('');
  await expect(send).toBeDisabled();
  // The disabled button says why.
  await expect(send).toHaveAccessibleDescription(/available once a supervisor is listed/);
  await expectAccessible(page);
  release();
  await expect(page.getByLabel(/^Select supervisor/)).toHaveValue('syn-user-0002');
  await expect(send).toBeEnabled();
  await expect(page.getByText(/Send for approval is available once/)).toHaveCount(0);
  await expectAccessible(page);
});

test('the worker adds the Status/Decision and sees the Case Closure Checklist', async ({ page }) => {
  await open(page, CASE_156_OPEN.id);
  await page.getByRole('tab', { name: 'Closure' }).click();
  await expect(page.getByRole('heading', { name: 'Decision', exact: true })).toBeVisible();
  for (const h of ['Requested date', 'Recommendation', 'Reviewer comments', 'Approval status', 'Approved by'])
    await expect(page.getByRole('columnheader', { name: h })).toBeVisible();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(/Please enter all required fields/)).toBeVisible();
  await page.locator('#sd-status').selectOption('closed');
  await page.locator('#sd-dec').selectOption('close-case');
  await page.getByLabel('Review comments').fill('SYN: the family met its goals.');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Case Closure Checklist' });
  await expect(dialog.getByText(/A check mark indicates that the activity has been completed/)).toBeVisible();
  await expect(dialog.getByText('Everyone on the case is confirmed')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Confirm closure' })).toBeVisible();
  await expectAccessible(page);
});

test('the supervisor approves or denies the closure on the Decision tab', async ({ page }) => {
  await open(page, CASE_156_REVIEW.id);
  // CJAMS keeps "Open" until the supervisor approves (v3 45m36s).
  await expect(page.getByText('Open / In progress')).toBeVisible();
  await page.getByRole('tab', { name: 'Closure' }).click();
  await expect(page.getByRole('cell', { name: 'Review' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'SYN: the family met its goals.' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Approve' })).toBeVisible();
  await page.getByRole('radio', { name: 'Denied' }).check();
  await expect(page.getByLabel(/^What needs to change/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit' })).toBeDisabled();
  await expectAccessible(page);
});

test('a closed case shows Closed / Close case, Closed On and Re-open case', async ({ page }) => {
  await open(page, CASE_156_CLOSED.id);
  await expect(page.getByText(/^Closed \/ Close/)).toBeVisible();
  // Increment 181 (O-11, CJAMS v3 f1390): no Family worker or Supervisor on a closed case's header.
  for (const label of ['Family worker', 'Supervisor'])
    await expect(
      page.locator(`xpath=//dt[normalize-space()="${label}"]/following-sibling::dd[1]`).first(),
    ).toHaveText('—');
  await page.getByRole('tab', { name: 'Closure' }).click();
  await expect(page.getByRole('cell', { name: 'Approved', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Re-open case' })).toBeVisible();
  await expectAccessible(page);
});

test('the approval inbox shows the CJAMS case and assessment columns', async ({ page }) => {
  await page.goto('/app/work/approvals');
  await page.getByRole('tab', { name: /^Cases pending approval/ }).click();
  for (const h of [
    'Case number',
    'Purchase auth ID',
    'Head of household',
    'Received date & time',
    'Service type',
    'Service sub type',
    'Event description',
  ])
    await expect(page.getByRole('columnheader', { name: h })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'In-home services' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: /^Assessments pending approval/ }).click();
  for (const h of ['Intake number', 'Sub type', '24 hour approval', 'Comments'])
    await expect(page.getByRole('columnheader', { name: h })).toBeVisible();
  await expect(page.getByRole('cell', { name: /^(Sub type: )?Safety Assessment$/ })).toBeVisible();
  await expectAccessible(page);
});
