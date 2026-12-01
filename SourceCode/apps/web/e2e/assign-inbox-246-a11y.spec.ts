import { expect, type Page, test } from '@playwright/test';
import { SESSION } from './fixtures-session';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 246 (out-of-home part B, B1): the supervisor's assign inbox. ASSIGN CASE / ASSIGN
 * SERVICE CASE / ASSIGN ADOPTION CASE (each only when that kind of case exists), TO BE ASSIGNED /
 * ASSIGNED / CLOSED, the B1 columns, and ASSIGN opening Route Service Case (Filter By UNIT, Workers
 * and Supervisors, the B1 grid). Zero WCAG 2.1 AA violations. Synthetic fixtures only.
 */
const row = (id: string, caseNumber: string, status: string, extra: object = {}) => ({
  id,
  caseNumber,
  status,
  programArea: 'in-home',
  subProgramArea: 'family-preservation',
  worker: status === 'to-be-assigned' ? '' : 'SYN Case Worker',
  supervisor: 'SYN Case Supervisor',
  openedAt: '2026-11-01T12:00:00Z',
  focus: 'SYN Ava R.',
  nextDue: null,
  headOfHousehold: 'SYN Dana R.',
  caseType: 'in-home',
  caseLabel: 'In-home services case',
  ...extra,
});
const SERVICE_ROWS = [
  row('syn-sc-246a', 'SC-26-24601', 'to-be-assigned'),
  row('syn-sc-246b', 'SC-26-24602', 'open', { headOfHousehold: null }),
  row('syn-sc-246c', 'SC-26-24603', 'closed'),
  row('syn-sc-246d', 'SC-26-24604', 'to-be-assigned', {
    programArea: 'adoption',
    subProgramArea: null,
    headOfHousehold: null,
    caseType: 'adoption',
    caseLabel: 'Adoption case',
  }),
];
const OPTIONS = {
  caseKind: 'service',
  caseNumber: 'SC-26-24601',
  awaitingAssignment: true,
  programArea: 'in-home',
  subProgramArea: 'family-preservation',
  programEditable: true,
  programAreas: [{ key: 'in-home', subAreas: ['family-preservation'] }],
  units: [
    { id: 'syn-ou-east', name: 'SYN East Team' },
    { id: 'syn-ou-west', name: 'SYN West Team' },
  ],
  defaultUnitId: 'syn-ou-east',
  workers: [
    {
      id: 'syn-user-w1',
      displayName: 'SYN East Worker',
      workerType: 'Case worker',
      unit: 'SYN East Team',
      homeUnitId: 'syn-ou-east',
      caseLoad: 4,
      totalCases: 9,
      available: true,
      zipCode: null,
    },
    {
      id: 'syn-user-w2',
      displayName: 'SYN West Worker',
      workerType: 'Case worker',
      unit: 'SYN West Team',
      homeUnitId: 'syn-ou-west',
      caseLoad: 2,
      totalCases: 3,
      available: true,
      zipCode: null,
    },
  ],
  supervisors: [
    {
      id: 'syn-user-s2',
      displayName: 'SYN East Supervisor',
      workerType: 'Case supervisor',
      unit: 'SYN East Team',
      homeUnitId: 'syn-ou-east',
      caseLoad: 6,
      totalCases: 20,
      available: true,
      zipCode: null,
    },
  ],
};
const CODE_VALUES: Record<string, { key: string; label: string }[]> = {
  'assignment-responsibility': [
    { key: 'family', label: 'Family' },
    { key: 'supervisor', label: 'Supervisor' },
  ],
  'program-area': [
    { key: 'in-home', label: 'In-home services' },
    { key: 'adoption', label: 'Adoption' },
  ],
  'sub-program-area': [{ key: 'family-preservation', label: 'Family preservation' }],
};
const SUPERVISOR = {
  ...SESSION,
  userId: 'syn-user-sup',
  displayName: 'SYN Case Supervisor',
};
const { ['investigation.case.read']: _cps, ...serviceOnly } = SUPERVISOR.permissions;

async function mockInbox(page: Page, session: object, services: object[]): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/platform/session') return route.fulfill({ json: session });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && CODE_VALUES[code]) return route.fulfill({ json: CODE_VALUES[code] });
    if (path === '/casework/cases') return route.fulfill({ json: services });
    if (/^\/casework\/cases\/[^/]+\/assign-options$/.test(path)) return route.fulfill({ json: OPTIONS });
    return route.fallback();
  });
}

test('the inbox: a tab per kind of case, the sub-tabs and the B1 columns', async ({ page }) => {
  await mockInbox(page, SUPERVISOR, SERVICE_ROWS);
  await page.goto('/app/home?inbox=service');
  const inbox = page.getByRole('region', { name: 'Assign case' });
  const kinds = inbox.getByRole('group', { name: 'Which kind of case' });
  await expect(kinds.getByRole('button')).toHaveText([
    'Assign case',
    'Assign service case',
    'Assign adoption case',
  ]);
  await expect(kinds.getByRole('button', { name: 'Assign service case' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const subs = inbox.getByRole('group', { name: 'Which cases' });
  await expect(subs.getByRole('button')).toHaveText(['To be assigned (1)', 'Assigned (1)', 'Closed (1)']);
  for (const name of [
    'Service case ID',
    'Head of household',
    'Type',
    'Program area',
    'Sub program area',
    'Status',
    'Action',
  ])
    await expect(inbox.getByRole('columnheader', { name, exact: true })).toBeVisible();
  const first = inbox.getByRole('row', { name: /SC-26-24601/ });
  await expect(first).toContainText('SYN Dana R.');
  await expect(first).toContainText('In-home services case');
  await expect(first).toContainText('In-home services');
  await expect(first).toContainText('Family preservation');
  await expectAccessible(page);
  // A closed case is listed, and no longer routed.
  await subs.getByRole('button', { name: /^Closed/ }).click();
  await expect(inbox.getByRole('button', { name: 'Assign case SC-26-24603' })).toBeDisabled();
  // The adoption case has its own tab.
  await kinds.getByRole('button', { name: 'Assign adoption case' }).click();
  await expect(subs.getByRole('button', { name: /^To be assigned/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(inbox.getByRole('row', { name: /SC-26-24604/ })).toContainText('Adoption case');
  await expect(inbox.getByRole('row', { name: /SC-26-24601/ })).toHaveCount(0);
  await expectAccessible(page);
  // CPS cases: ASSIGN CASE, whose first column is the case ID.
  await kinds.getByRole('button', { name: 'Assign case' }).click();
  await expect(inbox.getByRole('columnheader', { name: 'Case ID', exact: true })).toBeVisible();
});

test('Route Service Case: unit filter, Workers and Supervisors, the B1 grid', async ({ page }) => {
  await mockInbox(page, SUPERVISOR, SERVICE_ROWS);
  await page.goto('/app/home?inbox=service');
  await page
    .getByRole('region', { name: 'Assign case' })
    .getByRole('button', { name: 'Assign case SC-26-24601' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Route Service Case' });
  await expect(dialog).toContainText('Created Service Case #: SC-26-24601');
  await expect(dialog).not.toContainText('Intake Approved');
  await expect(dialog.getByLabel('Filter By UNIT')).toHaveValue('syn-ou-east');
  for (const name of [
    'Name',
    'Responsibility',
    'Case load',
    'Availability',
    'Zip code',
    'Type of worker',
    'Total cases',
  ])
    await expect(dialog.getByRole('columnheader', { name, exact: true })).toBeVisible();
  // Real case loads; no availability or staff zip code is recorded, so "—".
  await expect(
    dialog.getByRole('row', { name: /SYN East Worker .* 4 — — Case worker SYN East Team 9/ }),
  ).toBeVisible();
  await expect(dialog.getByRole('row', { name: /SYN West Worker/ })).toHaveCount(0);
  await dialog.getByLabel('Filter By UNIT').selectOption({ label: 'SYN West Team' });
  await expect(dialog.getByRole('row', { name: /SYN West Worker/ })).toBeVisible();
  await expectAccessible(page);
  await dialog.getByLabel('Filter By UNIT').selectOption({ label: 'SYN East Team' });
  await dialog.getByRole('tab', { name: 'Supervisors' }).click();
  await expect(
    dialog.getByRole('row', {
      name: /SYN East Supervisor Supervisor 6 — — Case supervisor SYN East Team 20/,
    }),
  ).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Assign later' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'SC-26-24601 waits with you to be assigned' }),
  ).toBeVisible();
});

test('without CPS cases or adoption cases, only ASSIGN SERVICE CASE', async ({ page }) => {
  await mockInbox(page, { ...SUPERVISOR, permissions: serviceOnly }, SERVICE_ROWS.slice(0, 3));
  await page.goto('/app/home');
  const kinds = page
    .getByRole('region', { name: 'Assign case' })
    .getByRole('group', { name: 'Which kind of case' });
  await expect(kinds.getByRole('button')).toHaveText(['Assign service case']);
  await expectAccessible(page);
});
