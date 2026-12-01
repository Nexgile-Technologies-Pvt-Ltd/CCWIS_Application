import { expect, type Page, test } from '@playwright/test';
import { CASE, REPORT_PENDING } from './fixtures-cps-ir';
import { PERSONS } from './fixtures-cps-ir';
import { SERVICE_CASE_ROWS } from './fixtures-casework';
import { mockApi, SESSION } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 157 (CJAMS application shell and dashboards, video 1 f0001–f0004, f0065, f0066, f0076;
 * video 3 f0436): header SEARCH, HELP, Contact Support, calendar, bell and the Child Welfare module
 * switcher; the caseworker's My Service Case / My IR Cases / My AR Cases grids; the supervisor's
 * Intake summary and Assign case; the Intake Referrals supervisor filter. Synthetic data only.
 */
const WITH_SEARCH = { ...SESSION, permissions: { ...SESSION.permissions, 'search.global.read': 'read' } };
const { ['workflow.approval.decide']: _decide, ...workerPermissions } = WITH_SEARCH.permissions;
const CASEWORKER = { ...WITH_SEARCH, displayName: 'SYN Case Worker', permissions: workerPermissions };

const IR_ROWS = [
  {
    id: CASE.id,
    caseNumber: 'CPS-26-00101',
    pathway: 'ir',
    caseLabel: 'Investigation',
    status: 'open',
    disposition: null,
    worker: 'SYN Case Worker',
    supervisor: 'SYN Case Supervisor',
    startedAt: '2026-10-20T15:00:00.000Z',
    focus: 'Avery T.',
    nextDue: null,
    purpose: 'cps',
    headOfHousehold: 'SYN Jordan Testparent',
    intakeReceivedAt: '2026-10-20T14:00:00.000Z',
    acceptedAt: '2026-10-20T16:00:00.000Z',
    jurisdiction: 'SYN County',
  },
  {
    id: '0199c000-0000-7000-8000-000000157002',
    caseNumber: 'CPS-26-00102',
    pathway: 'ir',
    caseLabel: 'Investigation',
    status: 'completed',
    disposition: 'unsubstantiated',
    worker: 'SYN Case Worker',
    supervisor: 'SYN Case Supervisor',
    startedAt: '2026-09-02T15:00:00.000Z',
    focus: 'Rowan A.',
    nextDue: null,
    purpose: 'cps',
    headOfHousehold: null,
    jurisdiction: 'SYN County',
  },
  {
    id: '0199c000-0000-7000-8000-000000157003',
    caseNumber: 'CPS-26-00103',
    pathway: 'ar',
    caseLabel: 'Family assessment',
    status: 'open',
    disposition: null,
    worker: 'SYN Case Worker',
    supervisor: 'SYN Case Supervisor',
    startedAt: '2026-10-22T15:00:00.000Z',
    focus: 'Quinn B.',
    nextDue: null,
    purpose: 'cps',
    jurisdiction: 'SYN County',
  },
];
const SERVICE_ROWS = SERVICE_CASE_ROWS.map((r, i) => ({
  ...r,
  reportNumber: `IR-26-0050${i}`,
  headOfHousehold: 'SYN Jordan Testparent',
  jurisdiction: 'SYN County',
  assignmentType: 'family',
  closedAt: null,
}));
const PENDING = [
  {
    ...REPORT_PENDING,
    summary: 'SYN narrative: the child said the caregiver was away.',
    sentToId: SESSION.userId,
    sentTo: SESSION.displayName,
    priorReports: 1,
    submittedAt: '2026-11-01T15:00:00.000Z',
    decisionDueAt: '2026-11-01T17:00:00.000Z',
  },
  {
    ...REPORT_PENDING,
    id: '0199c000-0000-7000-8000-000000157010',
    reportNumber: 'IR-26-00777',
    sentToId: 'syn-user-sup2',
    sentTo: 'SYN Other Supervisor',
    decisionDueAt: null,
  },
];

async function mockShell(page: Page, session: object): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/platform/session') return route.fulfill({ json: session });
    if (path === '/work/ui-settings')
      return route.fulfill({
        json: {
          sectionMenu: 'vertical',
          agencyShortName: 'CW',
          support: { email: 'helpdesk@agency.example', phone: '555-0100', hours: 'Weekdays 8 to 5' },
          helpLinks: [{ label: 'SYN user guide', url: 'https://agency.example/guide' }],
        },
      });
    if (path === '/investigation/cases') return route.fulfill({ json: IR_ROWS });
    if (path === '/casework/cases') return route.fulfill({ json: SERVICE_ROWS });
    if (path === '/intake/reports' && url.searchParams.get('scope') === 'pending')
      return route.fulfill({ json: PENDING });
    return route.fallback();
  });
}

test('header: Search, Contact Support, Help, calendar, bell and My profile in the user menu', async ({
  page,
}) => {
  await mockShell(page, WITH_SEARCH);
  await page.goto('/app/home');
  // Increment 195: on a phone the main navigation opens from its Menu button (increment 199: in the
  // header, below 768px; wider screens have the left side navigation).
  const mainNav = page.getByRole('navigation', { name: 'Main' });
  const phone = (page.viewportSize()?.width ?? 1280) < 768;
  // The Menu button can be clicked before the shell has finished loading, so retry the open.
  await expect(async () => {
    const search = mainNav.getByRole('link', { name: 'Search' });
    if (phone && !(await search.isVisible())) {
      await page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true }).click();
    }
    await expect(search).toBeVisible({ timeout: 2000 });
  }).toPass();
  if (phone) await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'My due dates' })).toHaveAttribute('href', '/app/home#next-up');

  await page.getByRole('button', { name: 'Contact Support' }).click();
  const support = page.getByRole('region', { name: 'Contact Support' });
  await expect(support.getByRole('link', { name: 'helpdesk@agency.example' })).toHaveAttribute(
    'href',
    'mailto:helpdesk@agency.example',
  );
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(support).toHaveCount(0);

  await page.getByRole('button', { name: 'Help' }).click();
  await expect(
    page.getByRole('region', { name: 'Help' }).getByRole('link', { name: /SYN user guide/ }),
  ).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');

  // Increment 162: the bell counts unread notifications of the inbox.
  const bell = page.getByRole('button', { name: 'Notifications, 1 unread' });
  await bell.click();
  const panel = page.getByRole('region', { name: 'Notifications' });
  await expect(panel.getByRole('link', { name: /Face-to-face contact/ }).first()).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(bell).toBeFocused();

  // Increment 198: the module grid is gone; what the user can access shows on My profile.
  await expect(page.getByRole('button', { name: 'Switch module' })).toHaveCount(0);
  await page.getByRole('button', { name: 'SYN Admin One' }).click();
  await page.getByRole('region', { name: 'Your account' }).getByRole('link', { name: 'My profile' }).click();
  await expect(page).toHaveURL(/\/app\/profile$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My profile');
  await expect(page.getByText('555-555-0101')).toBeVisible(); // Increment 222: the work phone.
  await expect(page.getByRole('heading', { name: 'What you can access' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Intake', level: 3 })).toBeVisible();
  await expectAccessible(page);
});

test('Search falls back to people by name and cases by number when the index is off', async ({ page }) => {
  await mockShell(page, WITH_SEARCH);
  await page.route('**/api/v1/search?**', (route) => route.fulfill({ json: { hits: [], available: false } }));
  await page.goto('/app/search');
  await page.getByRole('searchbox', { name: 'Name or number' }).fill('CPS-26-00101');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('Basic search', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'CPS-26-00101' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('searchbox', { name: 'Name or number' }).fill(PERSONS.child.familyName);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('link', { name: new RegExp(PERSONS.child.familyName) }).first()).toBeVisible();
});

test('Search shows the global search hits when the index is set up', async ({ page }) => {
  await mockShell(page, WITH_SEARCH);
  await page.route('**/api/v1/search?**', (route) =>
    route.fulfill({
      json: {
        available: true,
        hits: [
          {
            type: 'report',
            id: REPORT_PENDING.id,
            title: 'IR-26-00002',
            summary: 'SYN report',
            score: 3,
            link: `/app/intake/reports/${REPORT_PENDING.id}`,
          },
        ],
      },
    }),
  );
  await page.goto('/app/search');
  await page.getByRole('searchbox', { name: 'Name or number' }).fill('IR-26');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('link', { name: 'IR-26-00002' })).toBeVisible();
  await expect(page.getByText('Basic search', { exact: true })).toHaveCount(0);
  await expectAccessible(page);
});

test('caseworker dashboard: My Service Case, My IR Cases, My AR Cases with search, Closed and export', async ({
  page,
}) => {
  await mockShell(page, CASEWORKER);
  await page.goto('/app/home');
  // Mockups 2026-11-06: the three lists are the work card's My Cases tab, one list per pill button,
  // each still its own region named with its total.
  await page.getByRole('tab', { name: 'My Cases' }).click();
  const lists = page.getByRole('group', { name: 'Which case list' });
  await expect(lists.getByRole('button')).toHaveText([
    'My IR Cases (1)',
    'My Service Case (2)',
    'My AR Cases (1)',
    // Shown even with no adoption cases yet, as in the video.
    'My Adoption Cases (0)',
  ]);
  await expect(lists.getByRole('button', { name: 'My IR Cases (1)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('region', { name: /^My IR Cases Total Case: 1/ })).toBeVisible();
  const ir = page.getByRole('region', { name: /^My IR Cases/ });
  for (const name of [
    'Case number',
    'Type',
    'Focus',
    'Head of household',
    'Intake received date & time',
    'Start date & time',
    'Accepted date & time',
    'Status',
    'Jurisdiction',
  ])
    await expect(ir.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(ir.getByRole('link', { name: 'CPS-26-00101' })).toBeVisible();
  await expect(ir.getByRole('link', { name: 'CPS-26-00102' })).toHaveCount(0);
  await ir.getByRole('radio', { name: 'Closed' }).check();
  await expect(ir.getByRole('link', { name: 'CPS-26-00102' })).toBeVisible();
  await ir.getByRole('radio', { name: 'In Progress' }).check();
  await ir.getByLabel('Search Case #').fill('999');
  await ir.getByRole('button', { name: 'Search My IR Cases' }).click();
  await expect(ir.getByRole('link', { name: 'CPS-26-00101' })).toHaveCount(0);
  await ir.getByRole('button', { name: 'Reset' }).click();
  await expect(ir.getByRole('link', { name: 'CPS-26-00101' })).toBeVisible();
  // The row's Open button opens the case.
  await expect(ir.getByRole('button', { name: 'Open case CPS-26-00101' })).toBeVisible();
  await lists.getByRole('button', { name: /^My AR Cases/ }).click();
  await expect(
    page
      .getByRole('region', { name: /^My AR Cases Total Case: 1/ })
      .getByRole('link', { name: 'CPS-26-00103' }),
  ).toBeVisible();
  await expect(ir).toBeHidden();
  await lists.getByRole('button', { name: /^My Service Case/ }).click();
  const svc = page.getByRole('region', { name: /^My Service Case/ });
  for (const name of [
    'Head of household',
    'Program area',
    'End date & time',
    'Jurisdiction',
    'Assignment type',
  ])
    await expect(svc.getByRole('columnheader', { name, exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await svc.getByRole('button', { name: /Export all/ }).click();
  expect((await download).suggestedFilename()).toBe('my-service-case-open.csv');
  await expectAccessible(page);
});

test('supervisor dashboard: Intake summary tabs and columns, Assign case tabs', async ({ page }) => {
  await mockShell(page, WITH_SEARCH);
  await page.goto('/app/home');
  const summary = page.getByRole('region', { name: 'Intake summary' });
  for (const name of [
    'Intake number',
    'Submitted by',
    'Legal guardian',
    'Intake summary',
    'Received date & time',
    'Submitted date & time',
    'Time left',
    'Prior',
  ])
    await expect(summary.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(summary.getByText('SYN narrative: the child said the caregiver was away.')).toBeVisible();
  await expect(summary.getByText('-- Non CPS --')).toBeVisible();
  await summary.getByRole('button', { name: 'Completed / Closed' }).click();
  await expect(summary.getByRole('button', { name: 'Completed / Closed' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const assign = page.getByRole('region', { name: 'Assign case' });
  await expect(assign.getByRole('button', { name: /^To be assigned/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Increment 181 (re-check 1.182, 1.184): REOPEN. Increment 246 (B1): the inbox tabs per kind of
  // case (no adoption case here, so no ASSIGN ADOPTION CASE), TO BE ASSIGNED / ASSIGNED / CLOSED.
  await summary.getByRole('button', { name: 'Reopen' }).click();
  await expect(summary.getByRole('button', { name: 'Reopen' })).toHaveAttribute('aria-pressed', 'true');
  const kinds = assign.getByRole('group', { name: 'Which kind of case' });
  await expect(kinds.getByRole('button')).toHaveText(['Assign case', 'Assign service case']);
  for (const tab of ['Assigned', 'Closed'])
    await expect(assign.getByRole('button', { name: new RegExp(`^${tab} \\(\\d+\\)$`) })).toBeVisible();
  await expect(assign.getByRole('button', { name: /^On going/ })).toHaveCount(0);
  await kinds.getByRole('button', { name: 'Assign service case' }).click();
  await expect(kinds.getByRole('button', { name: 'Assign service case' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  for (const name of [
    'Service case ID',
    'Head of household',
    'Type',
    'Program area',
    'Sub program area',
    'Status',
    'Action',
  ])
    await expect(assign.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expectAccessible(page);
  await assign.getByRole('button', { name: /^Closed/ }).click();
  await expect(assign.getByRole('button', { name: /^Closed/ })).toHaveAttribute('aria-pressed', 'true');
  await expectAccessible(page);
});

test('Intake Referrals: the supervisor filter defaults to the signed-in supervisor', async ({ page }) => {
  await mockShell(page, WITH_SEARCH);
  await page.goto('/app/intake');
  await page.getByRole('tab', { name: 'Waiting for screening' }).click();
  const filter = page.getByLabel('Supervisor');
  await expect(filter).toHaveValue('me');
  // Increment 224: the rail's Recent activity links the same reports, so look in the list's grid.
  const report = page.getByRole('region', { name: 'Reports' }).getByRole('link', { name: 'IR-26-00777' });
  await expect(report).toHaveCount(0);
  await filter.selectOption({ label: 'SYN Other Supervisor' });
  await expect(report).toBeVisible();
  await filter.selectOption({ label: 'All supervisors' });
  await expect(report).toBeVisible();
  await expectAccessible(page);
});
