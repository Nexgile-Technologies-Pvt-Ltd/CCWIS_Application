import { addContactNote } from './contact-note';
import { assignLater, chooseSupervisor, pickWorker } from './pick';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { completeNewPerson } from './add-person';
import { routeToLocalServers } from './live-session';

/** Every signed-in context, closed after each test so open pages do not pile up over the run. */
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});

/**
 * Kinship navigation through the real UI on localhost (increment 19): the intake worker records a
 * kinship navigation request on the informal program; the supervisor approves and assigns; the
 * navigator records a kinship navigation contact and changes the case to the formal program.
 * Synthetic users; the password comes from the git-ignored .env.
 */
const PASSWORD = process.env['DEV_USER_PASSWORD'] ?? '';
const SHOTS = process.env['LIVE_SHOTS'] ?? 'test-results/live';
const family = Array.from({ length: 8 }, (_, i) =>
  String.fromCharCode((i === 0 ? 65 : 97) + Math.floor(Math.random() * 26)),
).join('');
let reportUrl = '';
let caseUrl = '';
let caseNumber = '';

async function signIn(browser: Browser, username: string): Promise<Page> {
  const context = await browser.newContext();
  opened.push(context);
  await routeToLocalServers(context);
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

test('KIN 1: the intake worker records a kinship navigation request', async ({ browser }) => {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  // Increment 190 (ROA-1): the CJAMS purpose label.
  await page.getByLabel('Kinship Navigation', { exact: true }).check();
  await page.getByLabel('Phone').check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('other');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('Kinship Caregiver');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.locator('#step-heading')).toContainText('Persons involved');
  for (const [given, dob, role] of [
    ['Quinn', '2016-05-05', 'Child'],
    ['Dana', '1958-06-06', 'Caregiver'],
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
  await expect(page.locator('#step-heading')).toContainText('Kinship Navigation');
  await page
    .getByRole('textbox', { name: /What the caller described/ })
    .fill('SYN: a grandparent asks for help with school and benefits.');
  // Increment 173 (CJAMS Kinship image35): the History Clearance Information is required.
  await page.getByRole('textbox', { name: /^History Clearance Information/ }).fill('Not Available');
  // Increment 175 (CJAMS Kinship r7-14): I&R with the Sub Type, the CJAMS lists, the referral.
  await page.getByRole('radio', { name: 'I&R', exact: true }).check();
  await page.getByRole('radio', { name: 'Informal', exact: true }).check();
  await page.getByLabel(/Type of Service Requested/).selectOption({ label: 'Kinship Care Services' });
  await page.getByLabel(/Suggested Type of Resource/).selectOption({ label: 'Relative' });
  await page.getByRole('radio', { name: 'No', exact: true }).check();
  await page.getByLabel(/Reason for Not Referring Local Dept Services/).fill('SYN: information only.');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  // The save moves on to the Decision tab once the request is stored; a tab click before then races it.
  await page.waitForURL(/step=review/);
  await expect(page.getByRole('tab', { name: 'Decision' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('cell', { name: 'I&R Informal' })).toBeVisible();
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor').first()).toBeVisible();
});

test('KIN 2: the supervisor approves and assigns the kinship navigator', async ({ browser }) => {
  const page = await signIn(browser, 'syn.supervisor');
  await page.goto(reportUrl);
  await page.getByLabel(/Approve: open a service case/).check();
  await page.getByRole('button', { name: 'Record decision' }).click();
  await assignLater(page);
  await page.getByRole('button', { name: 'Open the case' }).click();
  await page.waitForURL(/casework\/cases\//);
  caseUrl = page.url();
  caseNumber =
    /SVC-\d{2}-\d{5}/.exec((await page.getByRole('heading', { level: 1 }).textContent()) ?? '')?.[0] ?? '';
  await expect(page.getByText(/Kinship navigation · Informal/).first()).toBeVisible();
  await pickWorker(page.getByLabel(/Family worker/), 'SYN Case Worker');
  await page.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByText('Family worker assigned.')).toBeVisible();
});

test('KIN 3: a kinship navigation contact, then the change to the formal program', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await expect(page.getByRole('heading', { name: 'Program', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change the program' })).toBeDisabled();
  await page.getByRole('tab', { name: 'Contacts' }).click();
  // Increment 150: the CJAMS Add Notes form (Actions menu, required fields, rich-text notes).
  await addContactNote(page, {
    type: 'attempted',
    purpose: 'Kinship navigation services',
    seen: [`Dana ${family}`],
    subjects: [`Dana ${family}`],
    completed: false,
    text: 'SYN: called the caregiver about the formal program; left a message.',
  });
  await page.getByRole('tab', { name: 'Overview' }).click();
  await page.getByLabel('Change to').selectOption('formal');
  await page.getByLabel(/^Reason/).fill('SYN: the family now needs ongoing formal support.');
  await page.getByRole('button', { name: 'Change the program' }).click();
  await expect(page.getByText('Program changed.')).toBeVisible();
  await expect(page.getByText(/Kinship navigation · Formal/).first()).toBeVisible();
  await shot(page, 'kinship-01-formal');
  expect(caseNumber).toMatch(/^SVC-/);
});
