import { expect, type Page, test } from '@playwright/test';
import { PERSONS } from './fixtures-cps-ir';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 234 (OOH-25; spec part B §B4, §B5): the program assignment grid (CPS/Case ID, primary
 * and sub program area, start and end dates, reason for end, updated by, action) with MOVE, MOVE
 * HISTORY and ADD ASSIGNMENT; Out of Home is not offered by hand; after a removal is approved the
 * parent is offered the auxiliary program: the Program Assignment Alert (CONTINUE / CANCEL), then
 * Program Area*, Program Sub Area and Start Date with PREVIOUS / SAVE, sent with `confirmOpen`.
 * Zero WCAG 2.1 AA violations. Synthetic fixtures only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const ALERT =
  'There is an already existing Program Assignment that has not ended. Would you like to continue to add Program Assignment?';

test.describe.configure({ timeout: 90_000 });

const row = (over: Record<string, unknown>) => ({
  givenName: 'Avery',
  familyName: 'Testcase',
  subProgramArea: null,
  endOn: null,
  endReason: null,
  ifpsAtRisk: false,
  active: true,
  updatedBy: 'syn-user-0001',
  updatedByName: 'SYN Case Worker',
  ...over,
});
const ROWS = [
  row({ id: 'syn-pa-ooh', personId: PERSONS.child.id, programArea: 'out-of-home', startOn: '2026-10-20' }),
  row({
    id: 'syn-pa-old',
    personId: PERSONS.child.id,
    programArea: 'in-home-services',
    subProgramArea: 'consolidated-services',
    startOn: '2026-09-01',
    endOn: '2026-10-20',
    endReason: 'moved-program',
    active: false,
  }),
  row({
    id: 'syn-pa-parent',
    personId: PERSONS.parent.id,
    givenName: 'Jordan',
    programArea: 'in-home-services',
    subProgramArea: 'consolidated-services',
    startOn: '2026-09-01',
  }),
];
const SETTINGS = {
  subAreas: {
    'in-home-services': { subAreas: ['consolidated-services'], disabled: [] },
    'out-of-home': { subAreas: [], disabled: [] },
    'auxiliary-services': { subAreas: ['parent-guardian-out-of-home'], disabled: [] },
  },
  collateralRoles: [],
  systemOnly: ['out-of-home'],
};
const PROMPT = {
  personId: PERSONS.parent.id,
  givenName: 'Jordan',
  familyName: 'Testcase',
  startOn: '2026-10-20',
  programArea: 'auxiliary-services',
  subProgramArea: 'parent-guardian-out-of-home',
  hasOpenAssignment: true,
};
const CODES: Record<string, { key: string; label: string }[]> = {
  'program-area': [
    { key: 'in-home-services', label: 'In-home services' },
    { key: 'out-of-home', label: 'Out of Home' },
    { key: 'auxiliary-services', label: 'Auxiliary services' },
  ],
  'sub-program-area': [
    { key: 'consolidated-services', label: 'Consolidated services' },
    { key: 'parent-guardian-out-of-home', label: 'Parent or guardian of a child in out-of-home placement' },
  ],
  'program-end-reason': [{ key: 'moved-program', label: 'Moved to another program' }],
};

async function mockPrograms(page: Page, posts: unknown[]) {
  let prompts = [PROMPT];
  await page.route('**/api/v1/person/program-assignments**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith('/settings')) return route.fulfill({ json: SETTINGS });
    if (req.method() === 'POST') {
      posts.push(req.postDataJSON());
      prompts = [];
      return route.fulfill({ status: 201, json: { id: 'syn-pa-new' } });
    }
    return route.fulfill({ json: ROWS });
  });
  await page.route(`**/api/v1/casework/cases/${CASE_ID}/removal-parent-programs`, (route) =>
    route.fulfill({ json: prompts }),
  );
  await page.route('**/api/v1/config/code-tables/*/values', async (route) => {
    const key = /code-tables\/([^/]+)\/values/.exec(route.request().url())?.[1] ?? '';
    if (!CODES[key]) return route.fallback();
    return route.fulfill({ json: CODES[key]!.map((v, i) => ({ ...v, sortOrder: i, federalMapping: null })) });
  });
}

const card = (page: Page) =>
  page.locator('section', { has: page.getByRole('heading', { name: 'Program assignments' }) });

test('the grid, MOVE HISTORY, and Out of Home kept out of ADD ASSIGNMENT', async ({ page }) => {
  await mockApi(page);
  await mockPrograms(page, []);
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  const grid = page.getByRole('table', { name: 'Program assignments', exact: true });
  await expect(grid).toBeVisible();
  for (const name of [
    'CPS/Case ID',
    'Primary program area',
    'Sub program area',
    'Start date',
    'End date',
    'Reason for end',
    'Updated by',
    'Action',
  ])
    await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(grid.getByRole('cell', { name: SERVICE_CASE_IN_CARE.caseNumber }).first()).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Out of Home' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'SYN Case Worker' }).first()).toBeVisible();
  await expectAccessible(page);

  const history = page.getByRole('button', { name: 'Move history' });
  await history.click();
  await expect(history).toHaveAttribute('aria-expanded', 'true');
  const moves = page.getByRole('table', { name: 'Move history' });
  await expect(moves.getByRole('cell', { name: 'Moved to another program' })).toBeVisible();
  await expectAccessible(page);

  await card(page).getByRole('button', { name: 'Add assignment', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add assignment' });
  await dialog.getByLabel(/^Person/).selectOption({ label: 'Avery Testcase' });
  await dialog.getByRole('button', { name: 'Next' }).click();
  // The child has an open assignment: the alert first.
  const alert = page.getByRole('dialog', { name: 'Program Assignment Alert' });
  await expect(alert.getByText(ALERT)).toBeVisible();
  await expectAccessible(page);
  await alert.getByRole('button', { name: 'Continue' }).click();
  const area = page.getByRole('dialog', { name: 'Add assignment' }).getByLabel(/^Program Area/);
  await expect(area.locator('option', { hasText: 'Auxiliary services' })).toHaveCount(1);
  await expect(area.locator('option', { hasText: 'Out of Home' })).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(page.getByRole('dialog', { name: 'Program Assignment Alert' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('after a removal the parent is offered the auxiliary program; SAVE sends confirmOpen', async ({
  page,
}) => {
  const posts: unknown[] = [];
  await mockApi(page);
  await mockPrograms(page, posts);
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await expect(page.getByText('Program assignment for the parents')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Add assignment for Jordan Testcase' }).click();
  const alert = page.getByRole('dialog', { name: 'Program Assignment Alert' });
  await expect(alert.getByText(ALERT)).toBeVisible();
  await alert.getByRole('button', { name: 'Continue' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add assignment' });
  await expect(dialog.getByLabel(/^Program Area/)).toHaveValue('auxiliary-services');
  await expect(dialog.getByLabel(/^Program Sub Area/)).toHaveValue('parent-guardian-out-of-home');
  await expect(dialog.getByLabel(/^Start Date/)).toHaveValue('2026-10-20');
  // A missing start date shows the message and sends nothing.
  await dialog.getByLabel(/^Start Date/).fill('');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Please select Start Date.')).toBeVisible();
  await expectAccessible(page);
  expect(posts).toHaveLength(0);
  await dialog.getByLabel(/^Start Date/).fill('2026-10-20');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({
    personId: PERSONS.parent.id,
    recordType: 'casework.service-case',
    recordId: CASE_ID,
    programArea: 'auxiliary-services',
    subProgramArea: 'parent-guardian-out-of-home',
    startOn: '2026-10-20',
    confirmOpen: true,
  });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Program assignment for the parents')).toHaveCount(0);
  await expect(page.getByText('Program assignment added for Jordan Testcase.').first()).toBeVisible();
  await expectAccessible(page);
});
