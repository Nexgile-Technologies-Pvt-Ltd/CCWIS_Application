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
 * CPS Alternative Response through the real UI on localhost (increment 2): a neglect report is
 * screened to family assessment, the household is assessed, the AR summary is recorded and the case
 * closes with no finding. Synthetic users; the password comes from the git-ignored .env.
 */
const PASSWORD = process.env['DEV_USER_PASSWORD'] ?? '';
const SHOTS = process.env['LIVE_SHOTS'] ?? 'test-results/live';
// Random letters per run so earlier runs never look like duplicates of this one.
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

/**
 * Submits the assessment on screen and waits for the server to accept it. The notice text is the
 * same for every submit, so a notice left from the previous one would pass a visibility check while
 * this request is still running (and is cut off when the test ends).
 */
async function submitAssessment(page: Page): Promise<void> {
  const done = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      /\/assessments(\/[^/]+\/submit)?$/.test(new URL(r.url()).pathname) &&
      r.status() < 300,
  );
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await done;
  await expect(page.getByText('Assessment submitted to your supervisor.')).toBeVisible();
}

/** Approves `count` items of the given kinds (e.g. "Safety assessment|Risk assessment") for this case. */
async function approveAll(page: Page, kinds: string, count: number): Promise<void> {
  await page.goto('/app/work/approvals');
  // Increment 83: the approval queue is a paged grid; find the item with the search first.
  await page.getByRole('searchbox', { name: 'Search Approvals' }).fill(caseNumber);
  const name = new RegExp(`^Approve (${kinds}) · ${caseNumber}$`);
  const buttons = page.getByRole('button', { name });
  await expect(buttons).toHaveCount(count);
  for (let i = count; i > 0; i--) {
    await buttons.first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
    // Wait for the decided item to leave the queue before taking the next one.
    await expect(buttons).toHaveCount(i - 1);
  }
}

test.describe.configure({ mode: 'serial' });
test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

test('AR stage 1: a neglect report is recommended for family assessment', async ({ browser }) => {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  await page.getByLabel('Other', { exact: true }).check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('other');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('Neighbour');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  for (const [given, dob, role] of [
    ['Rowan', '2019-03-14', 'Alleged victim'],
    ['Sky', '2016-08-01', 'Household member'],
    ['Morgan', '1990-11-20', 'Alleged maltreator'],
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
    .fill('SYN narrative: the children were left without food over a weekend.');
  // Increment 148 (CJAMS): the History Clearance Information is required for CPS.
  await page
    .getByRole('textbox', { name: /^History Clearance Information/ })
    .fill('SYN: no prior CPS history found.');
  await page.getByRole('button', { name: 'Save narrative' }).click();
  await page.getByLabel('Maltreatment type').selectOption('neglect');
  await page.getByLabel('Alleged victim').selectOption({ label: `Rowan ${family}` });
  await page.getByLabel('Alleged maltreator').selectOption({ label: `Morgan ${family}` });
  await page.getByRole('button', { name: 'Add allegation' }).click();
  await expect(page.getByText('Allegation added.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  // Increment 144: no Safety step with the screening tool (its response time decision holds the criteria).
  // The side panel shows the result on every step, so wait for the screening step itself.
  await expect(page.locator('#step-heading')).toContainText('Screening');
  await completeSdm(page, 'Inadequate supervision');
  await expect(page.getByText('Family assessment').first()).toBeVisible();
  await shot(page, 'ar-01-screening');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Submit for screening' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor')).toBeVisible();
});

test('AR stage 2: supervisor screens in to family assessment', async ({ browser }) => {
  const page = await signIn(browser, 'syn.supervisor');
  await page.goto(reportUrl);
  await expect(page.getByLabel('Pathway')).toHaveValue('ar');
  await page.getByLabel('Note to the record').fill('SYN: neglect, low risk, no immediate threat');
  await page.getByRole('button', { name: 'Record decision' }).click();
  await assignInDialog(page);
  await expect(page.getByText('Case assigned successfully!')).toBeVisible();
  await page.getByRole('button', { name: 'Open the case' }).click();
  await page.waitForURL(/investigation\/cases\//);
  caseUrl = page.url();
  const subtitle =
    (await page
      .getByText(/^Case CPS-/)
      .first()
      .textContent()) ?? '';
  caseNumber = /CPS-\d{2}-\d{5}/.exec(subtitle)?.[0] ?? '';
  await expect(page.getByText('Family assessment', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('tab', { name: 'AR summary' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Appeal' })).toHaveCount(0);
});

test('AR stages 3–5: caseworker visits the family and assesses both children', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await page.getByRole('button', { name: 'Accept the case' }).click();
  await expect(page.getByText('Case accepted.')).toBeVisible();
  // Increment 127: relationships are recorded on the Household tab.
  await page.getByRole('tab', { name: 'Household', exact: true }).click();
  const rel = page.getByRole('form', { name: 'Record a relationship' });
  await rel.getByLabel('Person', { exact: true }).selectOption({ label: `Morgan ${family}` });
  await rel.getByLabel('is the').selectOption('parent');
  await rel.getByLabel('of', { exact: true }).selectOption({ label: `Rowan ${family}` });
  await rel.getByRole('button', { name: 'Record relationship' }).click();
  await expect(page.getByText('Relationship recorded.')).toBeVisible();
  await page.getByRole('tab', { name: 'Contacts and visits' }).click();
  // Increment 150: the CJAMS Add Notes form (Actions menu, required fields, rich-text notes).
  await addContactNote(page, {
    type: 'initial-face-to-face',
    location: 'child-residence',
    seen: ['Rowan', 'Sky', 'Morgan'].map((given) => `${given} ${family}`),
    subjects: [`Rowan ${family}`],
    text: 'SYN home visit with the whole family; food in the home.',
  });
  await page.getByRole('tab', { name: 'Assessments' }).click();
  for (const given of ['Rowan', 'Sky']) {
    // CW-ASMT-010: the child and the safety threats observed are required.
    await page.getByLabel('Child (required)', { exact: true }).selectOption({ label: `${given} ${family}` });
    await page.getByLabel('No safety threats observed').check();
    await page.getByLabel('Safety decision (required)').selectOption('safe');
    await submitAssessment(page);
  }
  await page.getByLabel('Instrument').selectOption('risk');
  await page.getByLabel('Number of prior reports (required)').fill('0');
  await page.getByLabel('Age of youngest child (years) (required)').fill('7');
  await page.getByLabel('Risk level (required)').selectOption('low');
  await submitAssessment(page);
});

test('AR stage 5: supervisor approves the three assessments', async ({ browser }) => {
  const page = await signIn(browser, 'syn.supervisor');
  await approveAll(page, 'Safety assessment|Risk assessment', 3);
});

test('AR stages 9–10: AR summary, completion request and approval with no finding', async ({ browser }) => {
  const worker = await signIn(browser, 'syn.caseworker');
  await worker.goto(caseUrl);
  await worker.getByRole('tab', { name: 'AR summary' }).click();
  // Labels carry a "(required)" marker and surrounding whitespace, so they are matched without anchors.
  await worker
    .getByLabel(/Explanations from everyone involved/)
    .fill('SYN: parent explained a missed pay cheque; both children confirm.');
  await worker.getByLabel(/Why the report was referred to AR/).fill('SYN: neglect, low risk.');
  await worker.getByLabel(/Who took part in the assessment/).fill('SYN: parent and both children.');
  await worker.getByLabel('Family needs supportive services').check();
  await worker
    .getByLabel(/Services recommended or provided/)
    .fill('SYN: referral to a food bank and a family support programme.');
  await worker.getByRole('button', { name: 'Save the AR summary' }).click();
  await expect(worker.getByText('AR summary saved.')).toBeVisible();
  await worker.getByRole('tab', { name: 'Completion' }).click();
  await shot(worker, 'ar-02-completion-checklist');
  // The header has the same button; wait for the completion form's own one before clicking it.
  // Increment 90 (CJAMS): everyone on the case is confirmed before completion.
  // Count down by the buttons themselves: the notice from the first confirm stays on screen.
  await expect(worker.getByRole('heading', { name: 'Household' })).toBeVisible();
  // CW-ASMT-006: people are confirmed in Overview > Household (no longer from the rail).
  await worker.getByRole('tab', { name: 'Household', exact: true }).click();
  const confirm = worker.getByRole('button', { name: /^Confirm / });
  for (let n = await confirm.count(); n > 0; n--) {
    await confirm.first().click();
    await expect(confirm).toHaveCount(n - 1);
  }
  await worker.getByRole('tab', { name: 'Completion' }).click();
  await expect(worker.getByRole('button', { name: 'Request completion' })).toHaveCount(2);
  await worker.getByRole('button', { name: 'Request completion' }).last().click();
  await expect(worker.getByText(/Completion requested/).first()).toBeVisible();
  const sup = await signIn(browser, 'syn.supervisor');
  await approveAll(sup, 'Case completion', 1);
  await sup.goto(caseUrl);
  await expect(sup.getByText('No finding (family assessment)').first()).toBeVisible();
  await shot(sup, 'ar-03-completed');
});
