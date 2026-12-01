import { expect, type Page, test } from '@playwright/test';
import { APPROVALS, CASE } from './fixtures-cps-ir';
import { SESSION } from './fixtures-session';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 225 (OOH-D-1, 2, 5; Q-1, Q-10): Case Connect in the CPS case header. The worker's
 * "Service Case - Connect" confirmation; the supervisor's choice of a new or an existing service
 * case (from the case or the Case connect review), the confirmation with the case number and "Yes,
 * go and assign", then Assign Service Case. Zero WCAG 2.1 AA violations. Synthetic fixtures only.
 */
const REQUEST = {
  id: 'syn-rq-connect',
  kind: 'service-connection',
  status: 'submitted',
  reasonCode: null,
  note: 'SYN: the child cannot stay home safely.',
  createdAt: CASE.startedAt,
};
const PENDING_CASE = { ...CASE, requests: [REQUEST] };
const STATUS = {
  connected: null,
  request: null,
  unsafeAssessment: false,
  blocking: false,
  familyCases: [],
};
const DECISION_STATUS = {
  ...STATUS,
  unsafeAssessment: true,
  request: {
    id: REQUEST.id,
    note: REQUEST.note,
    existingCaseId: null,
    submittedBy: 'syn-user-0001',
    submittedAt: CASE.startedAt,
    mine: false,
  },
  familyCases: [
    {
      id: 'syn-sc-family',
      caseNumber: 'SC-26-00031',
      status: 'open',
      county: 'Demo County',
      startOn: '2026-09-01',
      endOn: null,
    },
  ],
};
const RESULT = {
  serviceCaseId: 'syn-sc-new',
  caseNumber: 'SC-26-00042',
  created: true,
  awaitingAssignment: true,
};
const OPTIONS = {
  caseKind: 'service',
  caseNumber: RESULT.caseNumber,
  awaitingAssignment: true,
  programArea: 'child-protection',
  subProgramArea: 'cps-ir',
  programEditable: true,
  programAreas: [{ key: 'child-protection', subAreas: ['cps-ir'] }],
  units: [{ id: 'syn-ou-team', name: 'SYN Family Team' }],
  defaultUnitId: 'syn-ou-team',
  workers: [
    {
      id: 'syn-user-0001',
      displayName: 'SYN Case Worker',
      workerType: 'Case worker',
      unit: 'SYN Family Team',
      homeUnitId: 'syn-ou-team',
      caseLoad: 3,
      totalCases: 5,
      available: true,
      zipCode: null,
    },
  ],
  supervisors: [],
};
const NEW_CASE_ROW = {
  id: RESULT.serviceCaseId,
  caseNumber: RESULT.caseNumber,
  status: 'to-be-assigned',
  programArea: 'child-protection',
  subProgramArea: 'cps-ir',
  worker: '',
  supervisor: 'SYN Case Supervisor',
  openedAt: CASE.startedAt,
  focus: 'SYN Ava R.',
  nextDue: null,
  headOfHousehold: 'SYN Dana R.',
  caseType: 'child-protection',
  caseLabel: 'Child protection case',
};
const CODE_VALUES: Record<string, { key: string; label: string }[]> = {
  'assignment-responsibility': [
    { key: 'family', label: 'Family' },
    { key: 'child', label: 'Child' },
  ],
  'program-area': [{ key: 'child-protection', label: 'Child protection' }],
  'sub-program-area': [{ key: 'cps-ir', label: 'Investigative response' }],
};
const SUPERVISOR = {
  ...SESSION,
  userId: 'syn-user-sup',
  displayName: 'SYN Case Supervisor',
  permissions: {
    ...SESSION.permissions,
    'investigation.case.read': 'read',
    'investigation.case.approve': 'use',
    'casework.case.assign': 'use',
    'workflow.approval.decide': 'use',
  },
};

/** Routes this spec answers; the shared mocks answer the rest. */
async function mockConnect(
  page: Page,
  opts: { caseView: unknown; status: unknown; supervisor?: boolean },
  sent: { path: string; body: unknown }[],
): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (path === '/platform/session' && opts.supervisor) return route.fulfill({ json: SUPERVISOR });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && CODE_VALUES[code]) return route.fulfill({ json: CODE_VALUES[code] });
    if (path === `/investigation/cases/${CASE.id}` && method === 'GET')
      return route.fulfill({ json: opts.caseView });
    if (path === `/investigation/cases/${CASE.id}/case-connect`) return route.fulfill({ json: opts.status });
    if (path === `/casework/cases/${RESULT.serviceCaseId}/assign-options`)
      return route.fulfill({ json: OPTIONS });
    // Increment 246: the supervisor's inbox lists the new case to be assigned.
    if (path === '/casework/cases' && opts.supervisor) return route.fulfill({ json: [NEW_CASE_ROW] });
    if (method === 'POST' && path.startsWith('/investigation/cases/')) {
      sent.push({ path, body: route.request().postDataJSON() });
      if (path.endsWith('/connect')) return route.fulfill({ status: 201, json: RESULT });
      return route.fulfill({ status: 201, json: { id: CASE.id } });
    }
    return route.fallback();
  });
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('the worker: Case Connect in the header, "Yes, send for approval"', async ({ page }) => {
  const sent: { path: string; body: unknown }[] = [];
  await mockConnect(page, { caseView: CASE, status: STATUS }, sent);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('button', { name: 'Case Connect', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Service Case - Connect' });
  await expect(dialog).toContainText(
    'There is no currently connected service case. Would you like to request one? This will send a request to the supervisor for approval.',
  );
  // Q-1: not blocking by default, but the dialog says no Unsafe assessment was accepted.
  await expect(dialog).toContainText('No safety assessment with the outcome Child Unsafe');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Yes, send for approval' }).click();
  await expect(dialog).toBeHidden();
  expect(sent.find((s) => s.path.endsWith('/requests'))?.body).toEqual({
    kind: 'service-connection',
    note: '',
  });
  await expect(page.getByText('Request to open a service case sent to your supervisor.')).toBeVisible();
});

test('the worker: a blocking agency rule disables the request', async ({ page }) => {
  await mockConnect(page, { caseView: CASE, status: { ...STATUS, blocking: true } }, []);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('button', { name: 'Case Connect', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Service Case - Connect' });
  await expect(dialog).toContainText('accepted by the supervisor');
  await expect(dialog.getByRole('button', { name: 'Yes, send for approval' })).toBeDisabled();
});

test('the supervisor: new or existing case, Finish, then "Yes, go and assign"', async ({ page }) => {
  const sent: { path: string; body: unknown }[] = [];
  await mockConnect(page, { caseView: PENDING_CASE, status: DECISION_STATUS, supervisor: true }, sent);
  // The Case connect review links here with the request id.
  await page.goto(`/app/investigation/cases/${CASE.id}?connect=${REQUEST.id}`);
  const dialog = page.getByRole('dialog', { name: 'Service Case - Connect' });
  await expect(dialog.getByRole('radio', { name: 'Create a new service case' })).toBeChecked();
  // Demo validation (video 15, B1): the two choices with their help texts; Re-use shows the family's
  // cases in a grid (CASE NUMBER / STATUS / COUNTY / START DATE / END DATE) and needs a row.
  await expect(dialog).toContainText(
    'It creates a new service case, with household members, In-home & OOH placements and other services to a family.',
  );
  await expect(dialog).toContainText(
    'It re-activates existing service case for continue providing services to a family.',
  );
  await dialog.getByRole('radio', { name: 'Re-use' }).check();
  for (const column of ['Case number', 'Status', 'County', 'Start date', 'End date'])
    await expect(dialog.getByRole('columnheader', { name: column })).toBeVisible();
  await expect(dialog.getByRole('row').filter({ hasText: 'SC-26-00031' })).toContainText('Demo County');
  await expect(dialog.getByRole('button', { name: 'Finish' })).toBeDisabled();
  await dialog.getByRole('radio', { name: 'Create a new service case' }).check();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Finish' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Service case created: SC-26-00042');
  await expect(dialog).toContainText(
    'Connected service case created. Would you like to navigate to Assign Service Case Inbox?',
  );
  expect(sent.find((s) => s.path.endsWith(`/requests/${REQUEST.id}/connect`))?.body).toEqual({
    existingCaseId: null,
  });
  await expectAccessible(page);
  // Increment 246 (B1): "Yes, go and assign" lands on the ASSIGN SERVICE CASE tab of the inbox.
  await dialog.getByRole('button', { name: 'Yes, go and assign' }).click();
  await expect(page).toHaveURL(/\/app\/home\?inbox=service$/);
  const inbox = page.getByRole('region', { name: 'Assign case' });
  await expect(
    inbox
      .getByRole('group', { name: 'Which kind of case' })
      .getByRole('button', { name: 'Assign service case' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await inbox.getByRole('button', { name: 'Assign case SC-26-00042' }).click();
  const assign = page.getByRole('dialog', { name: 'Route Service Case' });
  await expect(assign).toContainText('Created Service Case #: SC-26-00042');
  // Not an intake approval: no "Intake Approved Successfully." banner.
  await expect(assign).not.toContainText('Intake Approved');
  await expectAccessible(page);
  await assign.getByRole('button', { name: 'Assign later' }).click();
  await expect(page.getByText(/SC-26-00042 waits with you to be assigned/)).toBeVisible();
});

test('the supervisor: an existing family case, then Assign later keeps it on the dashboard', async ({
  page,
}) => {
  const sent: { path: string; body: unknown }[] = [];
  await mockConnect(page, { caseView: PENDING_CASE, status: DECISION_STATUS, supervisor: true }, sent);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('button', { name: 'Case Connect', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Service Case - Connect' });
  await dialog.getByRole('radio', { name: 'Re-use' }).check();
  await dialog.getByRole('radio', { name: 'Select SC-26-00031' }).check();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Finish' }).click();
  expect(sent.find((s) => s.path.endsWith('/connect'))?.body).toEqual({ existingCaseId: 'syn-sc-family' });
  await dialog.getByRole('button', { name: 'Assign later' }).click();
  await expect(page.getByText(/stays with you on your dashboard/)).toBeVisible();
});

test('the approval queue: a Case connect review opens Case Connect at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockConnect(page, { caseView: PENDING_CASE, status: DECISION_STATUS, supervisor: true }, []);
  await page.route('**/api/v1/work/approvals', (route) =>
    route.fulfill({
      json: [
        ...APPROVALS,
        {
          ...APPROVALS[0],
          id: 'ap-connect',
          kind: 'investigation.case-request',
          title: 'Service case connection · CPS-26-00001',
          summary: 'Request to open a service case.',
          link: `/app/investigation/cases/${CASE.id}?connect=${REQUEST.id}`,
          group: 'case',
          event: 'Case connect review',
        },
      ],
    }),
  );
  await page.goto('/app/work/approvals');
  await page.getByRole('button', { name: 'Case Connect Service case connection · CPS-26-00001' }).click();
  const dialog = page.getByRole('dialog', { name: 'Service Case - Connect' });
  await expect(dialog.getByRole('radio', { name: 'Create a new service case' })).toBeVisible();
  await expectAccessible(page);
});
