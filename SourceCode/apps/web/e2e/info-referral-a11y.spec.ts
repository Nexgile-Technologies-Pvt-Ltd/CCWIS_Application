import { expect, test } from '@playwright/test';
import { IR_REQUEST_DRAFT, IR_REQUEST_PENDING, ROA_DRAFT, ROA_PENDING } from './fixtures-info-referral';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';
import { showRail } from './rail';

/** Information and referral screens (increment 4): zero WCAG 2.1 AA violations at desktop and 390 px. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('new report asks what the contact is about', async ({ page }) => {
  await page.goto('/app/intake/new');
  await expect(page.getByRole('radio', { name: 'Information and referral' })).toBeVisible();
  await expectAccessible(page);
});

for (const step of ['received', 'people', 'request', 'review']) {
  test(`information and referral step "${step}"`, async ({ page }) => {
    await page.goto(`/app/intake/reports/${IR_REQUEST_DRAFT.id}?step=${step}`);
    // Increment 137: the rail is "Report at a glance" (it was the purpose's live summary).
    // Increment 199: below 1280px the rail starts collapsed; open it to check what it shows.
    await showRail(page, 'Report at a glance');
    await expect(page.getByRole('heading', { name: 'Ready to submit' })).toBeVisible();
    await expectAccessible(page);
  });
}

test('the I&R tab shows the CJAMS checkboxes, Action taken and Agency type', async ({ page }) => {
  await page.goto(`/app/intake/reports/${IR_REQUEST_DRAFT.id}?step=request`);
  await expect(page.getByRole('heading', { name: /^[0-9]+[.] Information and referral$/ })).toBeVisible();
  await expect(page.getByLabel('Action taken')).toBeVisible();
  await expect(page.getByLabel('Agency type')).toBeVisible();
  await expect(page.getByText('Allegations')).toHaveCount(0);
  await expectAccessible(page);
});

test('increment 173: the I&R Requester Details ask for the zip code or a refusal', async ({ page }) => {
  await page.goto(`/app/intake/reports/${IR_REQUEST_DRAFT.id}?step=received`);
  await expect(page.getByRole('group', { name: 'Requester details' })).toBeVisible();
  await expect(page.getByLabel('Zip code (required)')).toHaveValue('00000');
  await page.getByLabel('Refuses to share zip code').check();
  await expect(page.getByLabel('Zip code', { exact: true })).toBeDisabled();
  await expect(page.getByRole('group', { name: 'Requester details' }).getByLabel(/Role/)).toHaveCount(0);
  await expectAccessible(page);
});

test('review: the I&R checks and the Status set and greyed', async ({ page }) => {
  await page.goto(`/app/intake/reports/${IR_REQUEST_DRAFT.id}?step=review`);
  const panel = page.locator('#intake-panel');
  await expect(panel.getByText('History Clearance Information')).toBeVisible();
  await expect(page.getByText('At least one allegation')).toHaveCount(0);
  await expect(page.getByLabel('Status (required)')).toBeDisabled();
  await expect(page.getByLabel('Status (required)')).toHaveValue('recommended-close-ir');
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeVisible();
  await expectAccessible(page);
});

test('supervisor decision on an I&R request', async ({ page }) => {
  await page.goto(`/app/intake/reports/${IR_REQUEST_PENDING.id}`);
  await expect(page.getByRole('heading', { name: 'Supervisor decision' })).toBeVisible();
  await expect(page.getByLabel(/Approve: information or referral provided/)).toBeVisible();
  await expect(page.getByLabel('Assign to (required)')).toHaveCount(0);
  await expectAccessible(page);
});

test('increment 173: an ROA CPS request has no screening and its own ROA CPS tab', async ({ page }) => {
  await page.goto(`/app/intake/reports/${ROA_DRAFT.id}?step=request`);
  await expect(page.getByRole('heading', { name: /^[0-9]+[.] ROA CPS$/ })).toBeVisible();
  await expect(page.getByLabel(/CPS ID/)).toHaveValue('SYN-CPS-0001');
  await expect(page.getByLabel('ROA state')).toHaveValue('SYN State');
  await expect(page.getByText('Find a CPS ID')).toBeVisible();
  await expect(page.getByRole('tab', { name: /Safety/ })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /Screening tool/ })).toHaveCount(0);
  await expectAccessible(page);
});

test('increment 173: the ROA Decision tab reads ROA-CPS and Progress ROA, greyed', async ({ page }) => {
  await page.goto(`/app/intake/reports/${ROA_DRAFT.id}?step=review`);
  const grid = page.getByRole('region', { name: 'Intake decision grid' });
  await expect(grid.getByRole('cell', { name: 'ROA-CPS' })).toHaveCount(2);
  await expect(page.getByLabel('Status (required)')).toHaveValue('request-close-roa');
  await expect(grid.getByRole('combobox', { name: /Intake recommendation/ })).toBeDisabled();
  await expectAccessible(page);
});

test('increment 173: the ROA supervisor recommends closing or returns; no screen out', async ({ page }) => {
  await page.goto(`/app/intake/reports/${ROA_PENDING.id}`);
  await expect(page.getByLabel('Recommended to close ROA CPS')).toBeVisible();
  await expect(page.getByLabel('Return to Worker')).toBeVisible();
  await expect(page.getByLabel(/Screen out|Do not approve|Close without action/)).toHaveCount(0);
  await expectAccessible(page);
});
