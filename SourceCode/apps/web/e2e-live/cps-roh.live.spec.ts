import { addContactNote } from './contact-note';
import { assignInDialog, chooseSupervisor } from './pick';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';

/** Every signed-in context, closed after each test so open pages do not pile up over the run. */
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
import { completeSdm } from './sdm';
import { completeNewPerson } from './add-person';

/**
 * Non-CPS risk of harm through the real UI on localhost (increment 3; increment 174, CJAMS): a
 * report whose only allegation is risk of harm opens a service case in casework (Open, response
 * timer), which closes with the Status/Decision dialog and the four-item checklist.
 * Synthetic users; the password comes from the git-ignored .env.
 */
const PASSWORD = process.env['DEV_USER_PASSWORD'] ?? '';
const SHOTS = process.env['LIVE_SHOTS'] ?? 'test-results/live';
const family = Array.from({ length: 8 }, (_, i) =>
  String.fromCharCode((i === 0 ? 65 : 97) + Math.floor(Math.random() * 26)),
).join('');
let reportUrl = '';
let caseUrl = '';
// Approvals are matched to this run's case, so leftovers from earlier runs in the queue are ignored.
let caseNumber = '';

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

test('ROH stage 1: a risk-of-harm-only report is recommended as a non-CPS service case', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  await page.getByLabel('Phone').check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('other');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('Family support worker');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  for (const [given, dob, role] of [
    ['Ellis', '2018-06-09', 'Alleged victim'],
    ['Dana', '1988-01-30', 'Alleged maltreator'],
  ] as const) {
    await page.getByLabel('Given name').fill(given);
    await page.getByLabel('Family name (required)').fill(family);
    await page.getByLabel('Date of birth').fill(dob);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'Create new person' }).click();
    // Increment 149 (CJAMS ADD PERSON INVOLVED): the whole profile, Person Role and Role.
    await completeNewPerson(page, role, dob);
    await expect(page.getByRole('button', { name: `Remove ${given} ${family}` })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  // Increment 119 (CJAMS): the incident date and location are required for CPS.
  await page.getByLabel(/^Date of the alleged incident/).fill('2026-10-01');
  await page.getByLabel(/^Where it happened/).fill('SYN family home');
  await page
    .getByLabel('What the reporter described (required)')
    .fill('SYN narrative: the family is about to lose its housing; the child is not harmed.');
  // Increment 148 (CJAMS): the History Clearance Information is required for CPS.
  await page
    .getByRole('textbox', { name: /^History Clearance Information/ })
    .fill('SYN: no prior CPS history found.');
  await page.getByRole('button', { name: 'Save narrative' }).click();
  await page.getByLabel('Maltreatment type').selectOption('risk-of-harm');
  await page.getByLabel('Alleged victim').selectOption({ label: `Ellis ${family}` });
  await page.getByLabel('Alleged maltreator').selectOption({ label: `Dana ${family}` });
  await page.getByRole('button', { name: 'Add allegation' }).click();
  await expect(page.getByText('Allegation added.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  // Increment 144: no Safety step with the screening tool (its response time decision holds the criteria).
  // The side panel shows the result on every step, so wait for the screening step itself.
  await expect(page.locator('#step-heading')).toContainText('Screening');
  await completeSdm(page, 'Risk of Domestic Violence');
  await expect(page.getByText('Risk of harm service case').first()).toBeVisible();
  await shot(page, 'roh-01-screening');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Submit for screening' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor')).toBeVisible();
});

test('ROH stage 2: screen in opens a risk-of-harm service case (CJAMS: not a CPS case)', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.supervisor');
  await page.goto(reportUrl);
  await expect(page.getByLabel('Pathway')).toHaveValue('roh');
  await page.getByRole('button', { name: 'Record decision' }).click();
  // Increment 174: the Assign Case dialog for the service case (Responsibility Family).
  await assignInDialog(page);
  await expect(page.getByText('Case assigned successfully!')).toBeVisible();
  await page.getByRole('button', { name: 'Open the case' }).click();
  await page.waitForURL(/casework\/cases\//);
  caseUrl = page.url();
  caseNumber =
    /SVC-\d{2}-\d{5}/.exec((await page.getByRole('heading', { level: 1 }).textContent()) ?? '')?.[0] ?? '';
  await expect(page.getByText('Risk of harm service case').first()).toBeVisible();
  await expect(page.getByText('Consolidated services').first()).toBeVisible();
  await expect(page.getByText(/Response due/).first()).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Closure' })).toBeVisible();
});

test('ROH stages 3–5: a contact, everyone confirmed, the Status/Decision and the four-item checklist', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await page.getByRole('tab', { name: 'Contacts' }).click();
  await addContactNote(page, {
    purpose: 'Case management',
    type: 'initial-face-to-face',
    seen: [`Ellis ${family}`, `Dana ${family}`],
    subjects: [`Ellis ${family}`],
    text: 'SYN visit: housing referral discussed with the parent.',
  });
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page.getByRole('button', { name: /^Confirm/ }).first()).toBeVisible();
  for (let i = await page.getByRole('button', { name: /^Confirm/ }).count(); i > 0; i--) {
    await page
      .getByRole('button', { name: /^Confirm/ })
      .first()
      .click();
    await expect(page.getByRole('button', { name: /^Confirm/ })).toHaveCount(i - 1);
  }
  await page.getByRole('tab', { name: 'Closure' }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('#sd-status').selectOption('closed');
  await page.locator('#sd-dec').selectOption('close-case');
  await page.getByLabel('Review comments').fill('SYN: the family moved into stable housing.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const checklist = page.getByRole('dialog', { name: 'Case Closure Checklist' });
  await expect(checklist.getByText(/Everyone on the case is confirmed/)).toBeVisible();
  await checklist.getByRole('button', { name: 'Confirm closure' }).click();
  await expect(page.getByText('Disposition updated successfully.')).toBeVisible();
  const sup = await signIn(browser, 'syn.supervisor');
  await sup.goto(caseUrl);
  await sup.getByRole('tab', { name: 'Closure' }).click();
  await sup.getByRole('radio', { name: 'Approve' }).check();
  await sup.getByRole('button', { name: 'Submit' }).click();
  await expect(sup.getByText('Case closed.')).toBeVisible();
  expect(caseNumber).toMatch(/^SVC-/);
  await shot(sup, 'roh-02-closed');
});
