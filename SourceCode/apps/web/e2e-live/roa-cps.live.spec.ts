import { assignLater, chooseSupervisor } from './pick';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';

/** Every signed-in context, closed after each test so open pages do not pile up over the run. */
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});

/**
 * Request of assistance (CPS) through the real UI on localhost (increment 5; increment 173, CJAMS ROA
 * CPS suites): a request from another state records the reporter, the narrative, the History
 * Clearance Information and the ROA CPS tab (no SDM, allegations or incident); the Decision tab is
 * fixed; the supervisor recommends closing it, which opens a service case for out of state.
 * Synthetic users; the password comes from the git-ignored .env.
 */
const PASSWORD = process.env['DEV_USER_PASSWORD'] ?? '';
const SHOTS = process.env['LIVE_SHOTS'] ?? 'test-results/live';
const family = Array.from({ length: 8 }, (_, i) =>
  String.fromCharCode((i === 0 ? 65 : 97) + Math.floor(Math.random() * 26)),
).join('');
let reportUrl = '';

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

test('ROA stage 1: a request from another state: reporter, narrative and the ROA CPS tab', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  // Increment 190 (ROA-1): the CJAMS purpose label.
  await page.getByLabel('ROA-CPS', { exact: true }).check();
  await page.getByLabel('ROA', { exact: true }).check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('other');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill(`Out-of-state caseworker ${family}`);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  // Wait for the save to move on, or it lands after the tab click and moves the page again.
  await page.waitForURL(/step=people/);
  // Increment 173 (CJAMS ROAIS-003): no SDM, no allegations; the ROA CPS tab after the persons.
  await expect(page.getByRole('tab', { name: /Screening tool/ })).toHaveCount(0);
  await page.getByRole('tab', { name: 'ROA CPS' }).click();
  await page
    .getByRole('textbox', { name: /What the caller described/ })
    .fill('SYN narrative: the other state asks us to visit a family who moved here.');
  await page.getByRole('textbox', { name: /^History Clearance Information/ }).fill('Not Available');
  await page.getByLabel(/Type of service requested/).selectOption({ label: 'Home Study' });
  await page.getByLabel('Out of State').check();
  await page.getByLabel('ROA state').selectOption({ label: 'Wisconsin' });
  await page.getByRole('button', { name: 'Save and continue' }).click();
  // The save moves on to the Decision tab once the narrative and the ROA CPS tab are stored.
  await page.waitForURL(/step=review/);
  await expect(page.getByRole('tab', { name: 'Decision' })).toHaveAttribute('aria-selected', 'true');
  // ROAIS-004: Status "Request to close ROA CPS", complaint and sub type "ROA-CPS", "Progress ROA".
  await expect(page.getByLabel('Status (required)')).toBeDisabled();
  await expect(page.getByRole('cell', { name: 'ROA-CPS' }).first()).toBeVisible();
  await expect(page.locator('#intake-panel').getByText('Request details recorded')).toBeVisible();
  await shot(page, 'roa-01-review');
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor').first()).toBeVisible();
});

test('ROA stage 2: "Recommended to close ROA CPS" out of state opens a service case', async ({ browser }) => {
  const page = await signIn(browser, 'syn.supervisor');
  await page.goto(reportUrl);
  await expect(page.getByText('Request of assistance (CPS)').first()).toBeVisible();
  await page.getByRole('tab', { name: 'ROA CPS' }).click();
  await expect(page.getByLabel(/Type of service requested/)).toHaveValue('home-study');
  await page.getByRole('tab', { name: 'Decision' }).click();
  // ROAIS-005 r27: the supervisor's choices; no screen out.
  await expect(page.getByLabel('Return to Worker')).toBeVisible();
  await expect(page.getByLabel('Screen out')).toHaveCount(0);
  await page.getByLabel('Recommended to close ROA CPS').check();
  await page.getByRole('button', { name: 'Record decision' }).click();
  // CJAMS ROAOOS-007/008 and the application overview: out of state opens a service case.
  await assignLater(page);
  await shot(page, 'roa-02-recommended-to-close');
});
