import { chooseSupervisor } from './pick';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';

/** Every signed-in context, closed after each test so open pages do not pile up over the run. */
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});

/**
 * Information and referral through the real UI on localhost (increment 4): the intake worker records
 * a request for help and what was provided; a supervisor approves it and no case opens.
 * Synthetic users; the password comes from the git-ignored .env.
 */
const PASSWORD = process.env['DEV_USER_PASSWORD'] ?? '';
const SHOTS = process.env['LIVE_SHOTS'] ?? 'test-results/live';
let reportUrl = '';
let reportNumber = '';

async function signIn(browser: Browser, username: string): Promise<Page> {
  const context = await browser.newContext();
  opened.push(context);
  const page = await context.newPage();
  await page.goto('/app/home');
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#kc-login').click();
  await page.waitForURL(/localhost:4200\/app\//);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  return page;
}

const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

test.describe.configure({ mode: 'serial' });
test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

test('I&R stage 1: the intake worker records the request and submits it', async ({ browser }) => {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  // Increment 190 (ROA-1): the CJAMS purpose label.
  await page.getByLabel('Information and Referral', { exact: true }).check();
  await page.getByLabel('Phone').check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  reportUrl = page.url().split('?')[0] ?? '';
  reportNumber =
    (await page
      .getByText(/^IR-\d{2}-\d{5}$/)
      .first()
      .textContent()) ?? '';
  await expect(page.getByRole('heading', { name: 'Ready to submit' })).toBeVisible();
  // Increment 173 (CJAMS TC_I&R_01): Requester Details; only the zip code is required.
  await page.getByLabel('First name', { exact: true }).fill('SYN');
  await page.getByLabel('Last name', { exact: true }).fill('Caller');
  await page.getByLabel('Zip code (required)').fill('00000');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page
    .getByRole('textbox', { name: /What the caller described/ })
    .fill('SYN caller asked where to find help with rent and food.');
  await page.getByRole('textbox', { name: /^History Clearance Information/ }).fill('Not Available');
  // Increment 173: the I&R checkboxes, Action taken and Agency type (all optional).
  await page.getByLabel('Food', { exact: true }).check();
  await page.getByLabel('Rental Assistance', { exact: true }).check();
  await page.getByLabel('Action taken').selectOption({ label: 'Referral made to another agency' });
  await page.getByLabel('Agency type').selectOption({ label: 'Transportation Assistance' });
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.locator('#intake-panel').getByText('History Clearance Information')).toBeVisible();
  await expect(page.getByLabel('Status (required)')).toBeDisabled();
  await shot(page, 'ir-01-review');
  // Increment 148 (CJAMS Decision tab): Status (Review) and the recommendation per sub-type.
  await page.getByRole('combobox', { name: /^Intake recommendation/ }).selectOption({ label: 'Screen In' });
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor').first()).toBeVisible();
});

test('I&R stage 2: the supervisor approves; the request closes and no case opens', async ({ browser }) => {
  const page = await signIn(browser, 'syn.supervisor');
  await page.goto(reportUrl);
  await expect(page.getByRole('heading', { name: 'Supervisor decision' })).toBeVisible();
  // Increment 148: the worker's recommendation per sub-type, read-only on the supervisor's decision.
  await expect(page.getByText('Screen In').first()).toBeVisible();
  // Increment 137: the request, the history and the comments are sections of the report.
  await page.getByRole('tab', { name: 'Information and referral' }).click();
  await expect(page.getByLabel('Action taken')).toHaveValue('referral-made-to-another-agency');
  // Increment 125 (CJAMS): the submission history, and the supervisor can change the intake first.
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Submission history' })).toBeVisible();
  await page.getByLabel('Add a comment').fill('SYN: checked the referral list.');
  await page.getByRole('button', { name: 'Add the comment' }).click();
  await expect(page.getByText('SYN: checked the referral list.')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Waiting' })).toBeVisible();
  await page.getByRole('tab', { name: 'Decision' }).click();
  await page.getByRole('button', { name: 'Edit the intake' }).click();
  await expect(page.getByText('You are changing this intake while reviewing it')).toBeVisible();
  await page.getByRole('button', { name: 'Back to the decision' }).click();
  await expect(page.getByRole('heading', { name: 'Supervisor decision' })).toBeVisible();
  await page.getByLabel(/Approve: information or referral provided/).check();
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(page.getByText('Approved. The request is closed as provided.')).toBeVisible();
  await expect(page.getByText('Closed at intake').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open the case' })).toHaveCount(0);
  expect(reportNumber).toMatch(/^IR-/);
  await shot(page, 'ir-02-approved');
});
