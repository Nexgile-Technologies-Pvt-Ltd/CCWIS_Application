import { expect, type Page, test } from '@playwright/test';
import { CASE, REPORT_DRAFT, REPORT_PENDING } from './fixtures-cps-ir';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 145 (CJAMS Supervisor List on submit, v1 f0055; Assign Case after "Intake Approved
 * Successfully", v1 f0072): the dialogs, zero WCAG 2.1 AA violations. Synthetic data.
 */
const SUPERVISORS = [
  {
    id: 'syn-user-sup',
    displayName: 'SYN Case Supervisor',
    roles: ['Case supervisor'],
    unit: 'SYN Family Team',
  },
  { id: 'syn-user-sup2', displayName: 'SYN Other Supervisor', roles: ['Case supervisor'], unit: null },
];
const row = (
  id: string,
  displayName: string,
  unitId: string | null,
  caseLoad: number,
  workerType = 'Case worker',
) => ({
  id,
  displayName,
  workerType,
  unit: unitId ? 'SYN Family Team' : null,
  homeUnitId: unitId,
  caseLoad,
  totalCases: caseLoad + 2,
  available: true,
  zipCode: null,
});
const OPTIONS = {
  caseKind: 'investigation',
  caseNumber: 'CPS-26-00009',
  awaitingAssignment: true,
  programArea: 'child-protection',
  subProgramArea: 'cps-ir',
  programEditable: false,
  units: [{ id: 'syn-ou-team', name: 'SYN Family Team' }],
  defaultUnitId: 'syn-ou-team',
  workers: [
    row('syn-user-0001', 'SYN Case Worker', 'syn-ou-team', 3),
    row('syn-user-0003', 'SYN Other Worker', null, 0),
  ],
  supervisors: [row('syn-user-sup2', 'SYN Other Supervisor', null, 1, 'Case supervisor')],
};
const CODE_VALUES: Record<string, { key: string; label: string }[]> = {
  'assignment-responsibility': [
    { key: 'primary', label: 'Primary worker' },
    { key: 'family', label: 'Family worker' },
    { key: 'child', label: 'Child worker' },
    { key: 'supervisor', label: 'Supervisor' },
  ],
  'program-area': [{ key: 'child-protection', label: 'Child protection' }],
  'sub-program-area': [{ key: 'cps-ir', label: 'Investigative response' }],
};

/** Routes this spec answers; the shared mocks answer the rest. */
async function mockDialogs(page: Page, sent: Record<string, unknown>[]): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && CODE_VALUES[code]) return route.fulfill({ json: CODE_VALUES[code] });
    if (path === '/users' && url.searchParams.get('capability') === 'intake.report.decide')
      return route.fulfill({ json: SUPERVISORS });
    if (path === '/work/ui-settings')
      return route.fulfill({ json: { sectionMenu: 'vertical', agencyShortName: 'CW' } });
    if (path === `/investigation/cases/${CASE.id}/assign-options`) return route.fulfill({ json: OPTIONS });
    if (method === 'POST') {
      sent.push({ path, body: route.request().postDataJSON() });
      if (path.endsWith('/decision'))
        return route.fulfill({ status: 201, json: { investigationId: CASE.id, serviceCaseId: null } });
      return route.fulfill({ status: 201, json: {} });
    }
    return route.fallback();
  });
}

test('Supervisor List: name, agency, type of worker, unit; a choice is required', async ({ page }) => {
  const sent: Record<string, unknown>[] = [];
  await mockApi(page);
  await mockDialogs(page, sent);
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=review`);
  await page.getByRole('button', { name: 'Submit for screening' }).click();
  const dialog = page.getByRole('dialog', { name: 'Supervisor List' });
  await expect(dialog).toBeVisible();
  for (const name of ['Name', 'Agency', 'Type of worker', 'Unit'])
    await expect(dialog.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(
    dialog.getByRole('row', { name: /SYN Case Supervisor CW Case supervisor SYN Family Team/ }),
  ).toBeVisible();
  await expect(dialog.getByRole('option', { name: /Any supervisor/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Choose a supervisor.');
  await dialog.getByRole('radio', { name: 'SYN Other Supervisor' }).check();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(dialog).toBeHidden();
  expect(sent.find((s) => String(s['path']).endsWith('/transitions/submit'))?.['body']).toMatchObject({
    supervisorId: 'syn-user-sup2',
  });
  // CPS-030: after the submit the worker is taken back to the dashboard.
  await expect(page).toHaveURL(/\/app\/home/);
});

test('Assign Case after approval: unit filter, tabs, responsibility per worker, program read-only', async ({
  page,
}) => {
  const sent: Record<string, unknown>[] = [];
  await mockApi(page);
  await mockDialogs(page, sent);
  await page.goto(`/app/intake/reports/${REPORT_PENDING.id}`);
  // The worker is no longer chosen on the decision form.
  await expect(page.getByLabel('Assign to', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Record decision' }).click();
  const dialog = page.getByRole('dialog', { name: 'Assign Case' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Intake Approved Successfully.')).toBeVisible();
  await expect(dialog.getByText('Created Case #: CPS-26-00009')).toBeVisible();
  // Filter By UNIT starts on the approver's unit: the worker without a unit is hidden.
  await expect(dialog.getByLabel('Filter By UNIT')).toHaveValue('syn-ou-team');
  await expect(dialog.getByRole('row', { name: /SYN Other Worker/ })).toHaveCount(0);
  for (const name of [
    'Responsibility',
    'Case load',
    'Availability',
    'Zip code',
    'Type of worker',
    'Total cases',
  ])
    await expect(dialog.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(
    // Increment 246: no availability or staff zip code is recorded, so both show "—".
    dialog.getByRole('row', { name: /SYN Case Worker .* 3 — — Case worker SYN Family Team 5/ }),
  ).toBeVisible();
  await expect(dialog.getByLabel('Program Area (required)')).toBeDisabled();
  await expect(dialog.getByLabel('Program Sub Area (required)')).toHaveValue('cps-ir');
  const assign = dialog.getByRole('button', { name: 'Assign', exact: true });
  await expect(assign).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'SYN Case Worker' }).check();
  await expect(assign).toBeDisabled(); // a responsibility is needed
  await dialog.getByLabel('Responsibility for SYN Case Worker').selectOption('family');
  await dialog.getByLabel('Filter By UNIT').selectOption('');
  await dialog.getByRole('checkbox', { name: 'SYN Other Worker' }).check();
  await dialog.getByLabel('Responsibility for SYN Other Worker').selectOption('child');
  await expect(
    dialog.getByLabel('Responsibility for SYN Other Worker').locator('option', { hasText: 'Supervisor' }),
  ).toHaveCount(0);
  await expectAccessible(page);
  await dialog.getByRole('tab', { name: 'Supervisors' }).click();
  await expect(dialog.getByRole('radio', { name: 'SYN Other Supervisor' })).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('tab', { name: 'Workers' }).click();
  await assign.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Case assigned successfully!')).toBeVisible();
  expect(sent.find((s) => String(s['path']).endsWith('/assign-team'))?.['body']).toEqual({
    workers: [
      { userId: 'syn-user-0001', responsibility: 'family' },
      { userId: 'syn-user-0003', responsibility: 'child' },
    ],
  });
});

test('Assign Case: ASSIGN LATER keeps the case with the supervisor', async ({ page }) => {
  await mockApi(page);
  await mockDialogs(page, []);
  await page.goto(`/app/intake/reports/${REPORT_PENDING.id}`);
  await page.getByRole('button', { name: 'Record decision' }).click();
  const dialog = page.getByRole('dialog', { name: 'Assign Case' });
  await dialog.getByRole('button', { name: 'Assign later', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText('Intake approved. Case CPS-26-00009 waits with you to be assigned.'),
  ).toBeVisible();
});

test('Return to the intake worker: no "Intake Approved" text anywhere, the return message', async ({
  page,
}) => {
  // Increment 182 (re-walk): the closed dialog's status region read "Intake Approved Successfully."
  await mockApi(page);
  await mockDialogs(page, []);
  await page.goto(`/app/intake/reports/${REPORT_PENDING.id}`);
  const approved = page.locator('[role=status]', { hasText: 'Intake Approved Successfully.' });
  await expect(page.getByRole('button', { name: 'Record decision' })).toBeVisible();
  await expect(approved).toHaveCount(0);
  await page.getByRole('radio', { name: 'Return to the intake worker' }).check();
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(page.getByText('Returned to the intake worker.')).toBeVisible();
  await expect(approved).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Assign Case' })).toBeHidden();
  await expectAccessible(page);
});
