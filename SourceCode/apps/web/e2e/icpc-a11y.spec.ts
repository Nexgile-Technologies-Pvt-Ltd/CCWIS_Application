import { expect, test } from '@playwright/test';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** ICPC outgoing requests (increment 49): zero WCAG 2.1 AA violations at desktop and 390 px. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('interstate tab: a draft waits for its last document; a sent request; a new batch', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Interstate (ICPC)' }).click();
  await expect(page.getByRole('heading', { name: 'Interstate placement (ICPC)' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Financial and medical plan' })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Send to the compact administrator' })).toBeDisabled();
  await expect(page.getByText('Sent to the receiving state').first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'New interstate placement request' })).toBeVisible();
  await expectAccessible(page);
});

test('increment 180: priority (Regulation 7), copy, the 100B placement status and closure reason', async ({
  page,
}) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Interstate (ICPC)' }).click();
  await expect(page.getByRole('group', { name: 'Priority placement (ICPC Regulation No. 7)' })).toBeVisible();
  await page.getByLabel('The court ordered a priority placement').check();
  await expect(page.getByLabel("The court's ground")).toBeVisible();
  await expect(page.getByText('Priority (Regulation 7)').first()).toBeVisible();
  await expect(page.getByText(/Placement made/).first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Report the placement status (ICPC-100B)' })).toBeVisible();
  await expect(page.getByLabel('Why supervision ended (ICPC-100B)')).toBeVisible();
  await expect(page.getByRole('button', { name: /Copy the request ICPC-26-00180/ })).toBeVisible();
  await expectAccessible(page);
});

test('ICPC requests: the compact administrator records the decision, resends, logs communications', async ({
  page,
}) => {
  await page.goto('/app/icpc');
  await expect(page.getByRole('heading', { name: /ICPC-26-00002/ })).toBeVisible();
  await expect(page.getByText('5 of 5 complete')).toBeVisible();
  await expect(page.getByText(/Wisconsin asked for school records/)).toBeVisible();
  await expect(page.getByRole('group', { name: "Receiving state's decision" })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record the decision' })).toBeDisabled();
  await expectAccessible(page);
});

test('ICPC requests: the administrator completes the checklist of a request under review (Q49-2)', async ({
  page,
}) => {
  await page.goto('/app/icpc');
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: /ICPC-26-00005/ }) });
  await expect(card.getByRole('group', { name: 'Required documents' })).toBeVisible();
  await expect(card.getByRole('checkbox')).toHaveCount(5);
  await expectAccessible(page);
});

test("incoming requests: assign the home study, record the decision, register another state's request", async ({
  page,
}) => {
  await page.goto('/app/icpc');
  await expect(page.getByRole('heading', { name: 'Incoming requests from other states' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Assign the home study' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Decision to send back' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Register an incoming request' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Register' })).toBeDisabled();
  await expectAccessible(page);
});

test('incoming requests: approving opens a courtesy supervision case with a chosen supervisor (Q50-1)', async ({
  page,
}) => {
  await page.goto('/app/icpc');
  const form = page.getByRole('group', { name: 'Decision to send back' });
  await form.getByLabel('Decision', { exact: true }).selectOption('approve');
  await expect(form.getByLabel('Supervisor of the courtesy supervision case')).toBeVisible();
  await expect(page.getByText('SVC-26-00062')).toBeVisible();
  await expectAccessible(page);
});
