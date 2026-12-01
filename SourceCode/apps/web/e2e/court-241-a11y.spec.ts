import { expect, type Page, type Route, test } from '@playwright/test';
import { PERSONS } from './fixtures-cps-ir';
import { courtView } from './fixtures-court';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** UI refinement 2026-11-17: the Court parts are tabs; open one by its name. */
const courtTab = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('tab', { name: new RegExp('^' + name) }).click();

/**
 * Increment 241 (OOH-11 to OOH-15; spec part B §B2): the Court sub-sections Petition Details,
 * Hearing Details, Court Order, Legal Custody and TPR. Petition grid and the read-only Court
 * Petition ID; the Court case numbers dialog; Schedule hearing, its grid and the 30-day banner;
 * Update Hearing with another hearing Yes; Legal Custody's child first and the custody values.
 * Zero WCAG 2.1 AA violations. Synthetic fixtures only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const BANNER = 'You have an upcoming hearing within the next 30 days, and have not yet filed the petition';

test.describe.configure({ timeout: 90_000 });

interface Call {
  method: string;
  url: string;
  ifMatch: string | undefined;
  body: Record<string, unknown>;
}

/** Records the court writes and answers them; the court view stays the fixture. */
async function recordWrites(page: Page): Promise<Call[]> {
  const calls: Call[] = [];
  const answer = async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    calls.push({
      method: req.method(),
      url: new URL(req.url()).pathname,
      ifMatch: req.headers()['if-match'],
      body: req.postDataJSON() as Record<string, unknown>,
    });
    return route.fulfill({ status: req.method() === 'POST' ? 201 : 200, json: { id: 'new', version: 1 } });
  };
  for (const path of [
    `**/api/v1/court/cases/${CASE_ID}/petitions`,
    `**/api/v1/court/cases/${CASE_ID}/court-cases`,
    '**/api/v1/court/petitions/**',
    '**/api/v1/court/hearings/**',
  ])
    await page.route(path, answer);
  return calls;
}

const openCourt = async (page: Page) => {
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await page.getByRole('tab', { name: 'Court', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Petition Details', exact: true })).toBeVisible();
};

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('Petition Details: help text, grid, Shelter by default, Court Petition ID to be confirmed, edit', async ({
  page,
}) => {
  const calls = await recordWrites(page);
  await openCourt(page);
  const menu = page.getByRole('tablist', { name: 'Court sections' });
  for (const name of ['Petition Details', 'Hearing Details', 'Court Order', 'Legal Custody', 'TPR'])
    await expect(menu.getByRole('tab', { name: new RegExp('^' + name) })).toBeVisible();
  await expect(page.getByText(/within 24 hours or the next business day/)).toBeVisible();
  const grid = page.getByRole('table', { name: 'Petitions' });
  for (const name of [
    'Client name',
    'Type of petition',
    "Child's attorney",
    'Agency attorney',
    'Court petition ID',
    'Action',
  ])
    await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'SYN-JV-26-001' })).toBeVisible();

  const form = page.getByRole('group', { name: 'Add petition details' });
  await expect(form.getByLabel(/^Type of petition/)).toHaveValue('shelter');
  await expect(form.getByLabel('Court petition ID')).toHaveValue('To be confirmed');
  await expect(form.getByLabel('Court petition ID')).toHaveAttribute('readonly', '');
  await form
    .getByRole('group', { name: /^Petition for child/ })
    .getByRole('checkbox', { name: 'Avery Testcase' })
    .check();
  await form
    .getByLabel(/^Court/)
    .first()
    .fill('SYN Juvenile Court');
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Petition details saved successfully')).toBeVisible();
  expect(calls.at(-1)).toMatchObject({
    method: 'POST',
    body: { type: 'shelter', childPersonIds: [PERSONS.child.id], court: 'SYN Juvenile Court' },
  });
  expect(calls.at(-1)?.body['docketNumber']).toBeUndefined();

  await grid.getByRole('button', { name: /^Edit the dependency petition/ }).click();
  const edit = page.getByRole('group', { name: 'Edit petition details' });
  await expect(edit.getByLabel('Court petition ID')).toHaveValue('SYN-JV-26-001');
  await edit.getByLabel('Court petition ID').fill('SYN-JV-26-002');
  await expectAccessible(page);
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1]).toMatchObject({
    method: 'PUT',
    url: '/api/v1/court/petitions/pt1',
    ifMatch: '1',
    body: { docketNumber: 'SYN-JV-26-002' },
  });
});

test('Hearing Details: banner, court case numbers dialog, schedule hearing and the hearing grid', async ({
  page,
}) => {
  const view = courtView(CASE_ID, true);
  await page.route(`**/api/v1/court/cases/${CASE_ID}`, (route) =>
    route.fulfill({
      json: { ...view, hearingAlerts: [{ message: BANNER, tone: 'warning', hearingIds: ['h2'] }] },
    }),
  );
  const calls = await recordWrites(page);
  await openCourt(page);
  await courtTab(page, 'Hearing Details');
  await expect(page.getByText(BANNER)).toBeVisible();
  const grid = page.getByRole('table', { name: 'Hearings', exact: true });
  for (const name of [
    'Court petition ID',
    'Hearing clients',
    'Scheduled hearing type',
    'Hearing date and time',
    'Hearing status',
    'Hearing notes',
    'Action',
  ])
    await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Concluded' }).first()).toBeVisible();

  await page.getByRole('button', { name: /^Court case numbers/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Court case numbers' });
  await expect(dialog.getByRole('cell', { name: 'SYN-CC-26-001' })).toBeVisible();
  await dialog.getByLabel(/^Client/).selectOption({ label: 'Jordan Testcase' });
  await dialog.getByLabel(/^Court case number/).fill('SYN-CC-26-002');
  await expect(dialog.getByLabel('End date')).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]).toMatchObject({
    method: 'POST',
    url: `/api/v1/court/cases/${CASE_ID}/court-cases`,
    body: { clientPersonId: PERSONS.parent.id, courtCaseNumber: 'SYN-CC-26-002' },
  });
  await dialog.getByRole('button', { name: 'Close' }).click();

  const schedule = page.getByRole('group', { name: 'Schedule hearing' });
  await schedule.getByLabel(/^Court petition/).selectOption('pt1');
  await schedule.getByLabel('Court case number').selectOption('cc1');
  await schedule.getByLabel(/^Scheduled hearing type/).selectOption('shelter');
  await schedule.getByLabel(/^Hearing date/).fill('2026-12-01');
  await schedule.getByLabel(/^Hearing time/).fill('09:30');
  await schedule.getByLabel('Date notice of hearing was sent to all parties').fill('2026-11-20');
  await schedule.getByLabel('Change of permanency will be requested during this hearing').check();
  await expectAccessible(page);
  await schedule.getByRole('button', { name: 'Add hearing' }).click();
  await expect(page.getByText('Hearing details saved successfully')).toBeVisible();
  const added = calls[1]!;
  expect(added).toMatchObject({
    method: 'POST',
    url: '/api/v1/court/petitions/pt1/hearings',
    body: {
      type: 'shelter',
      courtCaseId: 'cc1',
      details: { noticeSentOn: '2026-11-20', changeOfPermanency: true },
    },
  });
  const at = await page.evaluate(() => new Date('2026-12-01T09:30').toISOString());
  expect(added.body['scheduledAt']).toBe(at);
  await schedule.getByRole('button', { name: 'Clear' }).click();
  await expect(schedule.getByLabel(/^Court petition/)).toHaveValue('');
});

test('Update Hearing: status, per-client no further involvement, another hearing Yes', async ({ page }) => {
  const calls = await recordWrites(page);
  await openCourt(page);
  await courtTab(page, 'Hearing Details');
  await page
    .getByRole('table', { name: 'Hearings', exact: true })
    .getByRole('button', { name: /^Update the adjudicatory hearing/ })
    .click();
  const form = page.getByRole('group', { name: 'Update the adjudicatory hearing' });
  // The hearing is still ahead: it opens as Scheduled.
  await expect(form.getByLabel(/^Hearing status/)).toHaveValue('scheduled');
  await expect(form.getByLabel('Is there another court hearing scheduled?')).toHaveCount(0);
  await form.getByLabel(/^Hearing status/).selectOption('held');
  const nfi = form.getByRole('group', { name: 'No further involvement with court' });
  await nfi.getByLabel('Avery Testcase').check();
  const another = form.getByRole('group', { name: 'Is there another court hearing scheduled?' });
  await another.getByLabel('Yes').check();
  const update = form.getByRole('button', { name: 'Update' });
  await expect(update).toBeDisabled();
  await form.getByLabel(/^Next hearing date/).fill('2026-12-15');
  await form.getByLabel(/^Next hearing type/).selectOption('adjudicatory');
  await expectAccessible(page);
  await update.click();
  await expect(page.getByText('Hearing details saved successfully')).toBeVisible();
  expect(calls[0]).toMatchObject({
    method: 'POST',
    url: '/api/v1/court/hearings/h2/outcome',
    body: {
      status: 'held',
      anotherHearing: 'yes',
      nextHearing: { type: 'adjudicatory' },
      details: { hearingTypes: ['adjudicatory'], noFurtherInvolvementPersonIds: [PERSONS.child.id] },
    },
  });
});

test('Court Order and Legal Custody: the child first, Shelter care then Committed to the agency', async ({
  page,
}) => {
  await openCourt(page);
  await courtTab(page, 'Court Order');
  const orders = page.getByRole('table', { name: 'Concluded hearings' });
  await expect(orders.getByRole('button', { name: /^Record the order of the review hearing/ })).toBeVisible();
  await courtTab(page, 'Legal Custody');
  await expect(page.getByText('Please select the child to view Legal Custody Information')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add legal custody' })).toHaveCount(0);
  await page.getByLabel('Child', { exact: true }).selectOption({ label: 'Avery Testcase' });
  const grid = page.getByRole('table', { name: 'Legal custody' });
  for (const name of ['Investigation/Case ID', 'Legal custody', 'Legal custodian', 'Child name'])
    await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add legal custody' }).click();
  const form = page.getByRole('group', { name: /Add legal custody of Avery Testcase/ });
  const custody = form.getByLabel(/^Legal custody/);
  await custody.selectOption({ label: 'Shelter care order to agency' });
  await expect(custody.locator('option', { hasText: 'Committed to the agency' })).toHaveCount(1);
  await expect(form.getByLabel('Extension code')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Add information' })).toBeEnabled();
  await expectAccessible(page);
});
