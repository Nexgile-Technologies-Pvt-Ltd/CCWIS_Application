import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { ADOPTION_PLACED } from './fixtures-adoption';
import { BREAK_APPROVED, BREAK_FOR_SUPERVISOR, BREAK_NEW, ROUTE_OPTIONS } from './fixtures-break-link-283';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 283 (ADP4-23, ADP4-24, ADP4-26, ADP4-27, ADP4-29…ADP4-31, ADP4-34; decisions Q2, Q3;
 * defects D9, D10): the Break the link stop. "Add break link" with its prerequisites ticked from the
 * records, the court order date entered, submitted for approval; the supervisor's view with Approve
 * and Return; after the approval "Create the adoption case" with Route case and the confirmation, then
 * "Adoption case: <number>". Zero WCAG 2.2 AA violations. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const AID = ADOPTION_PLACED.id;
const PAGE = `/app/casework/cases/${CASE_ID}/adoption/${AID}/break-the-link`;

async function breakApi(page: Page, view: unknown) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  await mockApi(page);
  await page.route(`**/api/v1/casework/adoptions/${AID}/stepper`, (route) => route.fulfill({ json: view }));
  await page.route(`**/api/v1/casework/adoptions/${AID}/break-link**`, (route) => {
    const r = route.request();
    const path = new URL(r.url()).pathname.replace(`/api/v1/casework/adoptions/${AID}/break-link`, '') || '/';
    calls.push({ method: r.method(), path, body: r.postDataJSON() });
    if (path === '/route-options') return route.fulfill({ json: ROUTE_OPTIONS });
    if (path === '/adoption-case')
      return route.fulfill({
        status: 201,
        json: {
          adoptionCaseId: '0199c000-0000-7000-8000-00000000ac01',
          caseNumber: 'ADP-26-00001',
          message: 'Adoption case: ADP-26-00001',
        },
      });
    if (path === '/submit')
      return route.fulfill({ status: 201, json: { message: 'Adoption break the link saved successfully.' } });
    return route.fulfill({ json: { id: AID } });
  });
  await page.route('**/api/v1/work/approvals/*/decide', (route) => {
    calls.push({ method: 'POST', path: 'decide', body: route.request().postDataJSON() });
    return route.fulfill({ status: 201, json: { message: 'Break the link is approved successfully.' } });
  });
  return calls;
}

test('Add break link: the prerequisites tick from the records; the court order date; submit (ADP4-23, ADP4-24)', async ({
  page,
}) => {
  const calls = await breakApi(page, BREAK_NEW);
  await page.goto(PAGE);
  await expect(page.getByRole('heading', { name: 'Break the link', level: 2, exact: true })).toBeVisible();
  await expect(page.getByText('No break link added')).toBeVisible();
  await page.getByRole('button', { name: 'Add break link' }).click();
  const form = page.getByRole('dialog', { name: 'Add break link' });
  await expect(form.getByRole('checkbox', { name: /Child is legally free/ })).toBeChecked();
  await expect(form.getByRole('checkbox', { name: /Child is legally free/ })).toBeDisabled();
  await expect(
    form.getByRole('checkbox', { name: /approved pre-adoptive placement and removal/ }),
  ).toBeChecked();
  await expect(form.getByRole('checkbox', { name: /agreement has been signed/ })).toBeChecked();
  await expect(form.getByRole('checkbox', { name: /Adoption has been finalized/ })).toBeChecked();
  await expect(form.getByText('SYN Adoptive Home Willow')).toBeVisible();
  // D9: the finalisation date is the decree's order date.
  await expect(form.getByText('Finalization date (adoption decree)')).toBeVisible();
  await expect(form.getByText(/placement and removal episode is closed/)).toBeVisible();
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(form.getByRole('alert')).toHaveText('Please select the associated court order date.');
  await form.getByLabel('Associated court order date (required)').fill('2026-11-03');
  await form.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Adoption break the link saved successfully.')).toBeVisible();
  expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ courtOrderOn: '2026-11-03' });
  expect(calls.some((c) => c.path === '/submit')).toBe(true);
});

test('the supervisor views the same facts and approves (ADP4-26, ADP4-27, D10)', async ({ page }) => {
  const calls = await breakApi(page, BREAK_FOR_SUPERVISOR);
  await page.goto(PAGE);
  const grid = page.getByRole('region', { name: 'Break the link' });
  await expect(grid.getByRole('cell', { name: 'Waiting for the supervisor' })).toBeVisible();
  await expect(grid.getByRole('button', { name: /Edit/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'View break link' }).click();
  const view = page.getByRole('dialog', { name: 'View break link' });
  await expect(
    view.getByRole('checkbox', { name: /approved pre-adoptive placement and removal/ }),
  ).toBeChecked();
  await expect(view.getByText('Child removal start date')).toBeVisible();
  await expect(view.getByRole('button', { name: 'Submit for approval' })).toHaveCount(0);
  await expectAccessible(page);
  await view.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Break the link is approved successfully.')).toBeVisible();
  expect(calls.find((c) => c.path === 'decide')?.body).toMatchObject({ decision: 'approve' });
});

test('approved: Create the adoption case, Route case, confirm, then the case number (ADP4-29…ADP4-34)', async ({
  page,
}) => {
  const calls = await breakApi(page, BREAK_APPROVED);
  await page.goto(PAGE);
  await expect(page.getByRole('cell', { name: 'Approved', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Create the adoption case' }).click();
  const route = page.getByRole('dialog', { name: 'Route case' });
  await expect(route.getByRole('columnheader', { name: 'Total cases' })).toBeVisible();
  await expect(route.getByLabel('Family name (required)')).toHaveValue('Willow');
  await expect(route.getByRole('button', { name: 'Assign' })).toBeDisabled();
  await route.getByLabel('SYN Worker Lee').check();
  await expectAccessible(page);
  await route.getByRole('button', { name: 'Assign' }).click();
  const confirm = page.getByRole('dialog', { name: 'Create the adoption case?' });
  await expect(confirm.getByText(/a new client will be created/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Yes, create it' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Adoption case: ADP-26-00001' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the adoption case' })).toHaveAttribute(
    'href',
    /\/app\/casework\/cases\/0199c000-0000-7000-8000-00000000ac01$/,
  );
  expect(calls.find((c) => c.path === '/adoption-case')?.body).toEqual({
    workerId: ROUTE_OPTIONS.workers[0]!.id,
    givenName: 'Avery',
    familyName: 'Willow',
  });
  await expectAccessible(page);
});
