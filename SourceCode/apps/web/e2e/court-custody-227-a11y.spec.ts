import { expect, test } from '@playwright/test';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** UI refinement 2026-11-17: the Court parts are tabs; open one by its name. */
const courtTab = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('tab', { name: new RegExp('^' + name) }).click();

/**
 * Increment 227 (OOH-D-12): Court › Legal custody is a grid (case ID, legal custody, legal
 * custodian, child, begin and end dates, View, Edit, Delete) with + Add; the form pre-fills the
 * chosen person's relationship to the child, address and phone; Edit sends If-Match with the
 * version; Delete asks for the reason. Zero WCAG 2.1 AA violations. Synthetic fixtures only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;

// Several axe passes per test (grid, view, form, dialog): give them room on a loaded machine.
test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

const openCourt = async (page: import('@playwright/test').Page) => {
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await page.getByRole('tab', { name: 'Court', exact: true }).click();
  await courtTab(page, 'Legal Custody');
  await expect(page.getByRole('heading', { name: 'Legal Custody', exact: true })).toBeVisible();
  // Increment 241 (OOH-14, spec part B §B2): the child first, then the grid.
  await page.getByLabel('Child', { exact: true }).selectOption({ label: 'Avery Testcase' });
};

test('the legal custody grid, its view and the add form pre-filled from the chosen person', async ({
  page,
}) => {
  await openCourt(page);
  const grid = page.getByRole('table', { name: 'Legal custody' });
  for (const name of [
    'Investigation/Case ID',
    'Legal custody',
    'Legal custodian',
    'Child name',
    'Begin date',
    'End date',
  ])
    await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'SVC-26-00042' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Current' })).toBeVisible();
  await expectAccessible(page);

  await grid.getByRole('button', { name: /^View legal custody of Avery Testcase/ }).click();
  const view = page.getByRole('region', { name: /Legal custody of Avery Testcase/ });
  await expect(view.getByText('SYN: shelter care order')).toBeVisible();
  await expectAccessible(page);
  await view.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Add legal custody' }).click();
  const form = page.getByRole('group', { name: 'Add legal custody' });
  await form
    .getByLabel('Name/Relationship (a person on the case)')
    .selectOption({ label: 'Jordan Testcase' });
  await expect(form.getByLabel('Relationship', { exact: true })).toHaveValue('Biological mother');
  await expect(form.getByLabel('Address')).toHaveValue('7 SYN Lane, SYN Town, MN 55101');
  await expect(form.getByLabel('Home phone')).toHaveValue('555-0142');
  await expectAccessible(page);
});

test('edit sends the version; delete asks for the reason', async ({ page }) => {
  const calls: { method: string; ifMatch: string | undefined; body: unknown }[] = [];
  await page.route(`**/api/v1/court/cases/${CASE_ID}/custody/c1`, async (route) => {
    const req = route.request();
    calls.push({ method: req.method(), ifMatch: req.headers()['if-match'], body: req.postDataJSON() });
    await route.fulfill({ json: { id: 'c1', version: 3 } });
  });
  await openCourt(page);
  const grid = page.getByRole('table', { name: 'Legal custody' });

  await grid.getByRole('button', { name: /^Edit legal custody of Avery Testcase/ }).click();
  const form = page.getByRole('group', { name: 'Edit legal custody' });
  await expect(form).toHaveAccessibleName(/Edit legal custody of Avery Testcase/);
  await expect(form.getByLabel('Reason')).toHaveValue('SYN: shelter care order');
  await form.getByLabel('End date').fill('2026-10-31');
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Update' }).click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]).toMatchObject({
    method: 'PUT',
    ifMatch: '2',
    body: { custodian: 'agency', toOn: '2026-10-31' },
  });
  await expect(page.getByText('Court - Legal custody saved successfully')).toBeVisible();

  await grid.getByRole('button', { name: /^Delete legal custody of Avery Testcase/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete legal custody' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(/^Reason for deleting/).fill('SYN: recorded on the wrong child');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1]).toMatchObject({
    method: 'DELETE',
    ifMatch: '2',
    body: { reason: 'SYN: recorded on the wrong child' },
  });
  await expect(page.getByText('Court - Legal custody deleted successfully')).toBeVisible();
});
