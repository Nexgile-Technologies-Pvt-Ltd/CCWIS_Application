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
 * CPS-IR through the real UI on localhost: Keycloak sign-in, API, PostgreSQL. Synthetic users and
 * the password come from the local, git-ignored .env (DEV_USER_PASSWORD); nothing here is a secret.
 */
const PASSWORD = process.env['DEV_USER_PASSWORD'] ?? '';
const SHOTS = process.env['LIVE_SHOTS'] ?? 'test-results/live';
// Random letters per run so earlier runs never look like duplicates of this one (fit < 95).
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

test('stage 1: intake worker records a report with the guided intake', async ({ browser }) => {
  const page = await signIn(browser, 'syn.intake');
  await shot(page, '01-intake-workspace');
  await page.getByRole('link', { name: 'New report' }).first().click();
  await page.getByLabel('Phone').check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('education');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('School counsellor');
  await page.getByLabel('Mandated reporter (receives a disposition notice)').check();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  for (const [given, dob, role] of [
    ['Avery', '2024-03-03', 'Alleged victim'],
    ['Jordan', '1994-07-21', 'Alleged maltreator'],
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
  await shot(page, '02-intake-people');
  await page.getByRole('button', { name: 'Continue' }).click();
  // Increment 119 (CJAMS): the incident date and location are required for CPS.
  await page.getByLabel(/^Date of the alleged incident/).fill('2026-10-01');
  await page.getByLabel(/^Where it happened/).fill('SYN family home');
  await page
    .getByLabel('What the reporter described (required)')
    .fill('SYN narrative: the counsellor saw bruising on the child’s arm.');
  // Increment 148 (CJAMS): the History Clearance Information is required for CPS.
  await page
    .getByRole('textbox', { name: /^History Clearance Information/ })
    .fill('SYN: no prior CPS history found.');
  await page.getByRole('button', { name: 'Save narrative' }).click();
  await page.getByLabel('Maltreatment type').selectOption('physical-abuse');
  await page.getByLabel('Alleged victim').selectOption({ label: `Avery ${family}` });
  await page.getByLabel('Alleged maltreator').selectOption({ label: `Jordan ${family}` });
  await page.getByRole('button', { name: 'Add allegation' }).click();
  await expect(page.getByText('Allegation added.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  // Increment 144: no Safety step with the screening tool (its response time decision holds the criteria).
  // The side panel shows the result on every step, so wait for the screening step itself.
  await expect(page.locator('#step-heading')).toContainText('Screening');
  await completeSdm(page, 'Non-accidental physical injury');
  await expect(page.getByText('24 hours').first()).toBeVisible();
  await shot(page, '03-intake-screening');
  // Increment 137: the glance rail beside every section, and the record's History section.
  await expect(page.getByRole('heading', { name: 'Ready to submit' })).toBeVisible();
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Timeline' })).toBeVisible();
  await page.getByRole('button', { name: 'Review before submitting' }).click();
  await expect(page.locator('#step-heading')).toContainText('Decision');
  await page.getByRole('button', { name: 'Submit for screening' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor')).toBeVisible();
  await shot(page, '04-intake-submitted');
});

test('stage 2: supervisor screens in and assigns a caseworker', async ({ browser }) => {
  const page = await signIn(browser, 'syn.supervisor');
  await shot(page, '05-supervisor-workspace');
  await page.goto(reportUrl);
  // Increment 137: the supervisor deciding opens on the Decision section of the report.
  await expect(page.locator('#step-heading')).toHaveText('Decision');
  // SDM recommends family assessment (no investigative factor); the supervisor chooses investigation and says why.
  await page.getByLabel('Pathway').selectOption('ir');
  await expect(
    page.getByText('required: the decision differs from the screening tool recommendation'),
  ).toBeVisible();
  await page.getByLabel('Note to the record').fill('SYN: physical abuse of a child under 3');
  await shot(page, '06-screening-decision');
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
});

test('stages 3–5: caseworker accepts, records the visit, relationship and assessments', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await shot(page, '07-caseworker-workspace');
  await page.goto(caseUrl);
  // The response timer shows on the case (the workspace list is capped and fills with older walks).
  await expect(page.getByText(/Face-to-face contact/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Accept the case' }).click();
  await expect(page.getByText('Case accepted.')).toBeVisible();
  // Increment 127: relationships are recorded on the Household tab.
  await page.getByRole('tab', { name: 'Household', exact: true }).click();
  const rel = page.getByRole('form', { name: 'Record a relationship' });
  await rel.getByLabel('Person', { exact: true }).selectOption({ label: `Jordan ${family}` });
  await rel.getByLabel('is the').selectOption('parent');
  await rel.getByLabel('of', { exact: true }).selectOption({ label: `Avery ${family}` });
  await rel.getByRole('button', { name: 'Record relationship' }).click();
  await expect(page.getByText('Relationship recorded.')).toBeVisible();
  await page.getByRole('tab', { name: 'Contacts and visits' }).click();
  // Increment 150: the CJAMS Add Notes form (Actions menu, required fields, rich-text notes).
  await addContactNote(page, {
    type: 'initial-face-to-face',
    location: 'child-residence',
    seen: [`Avery ${family}`, `Jordan ${family}`],
    subjects: [`Avery ${family}`],
    extras: ['The child was seen alone'],
    text: 'SYN home visit; child seen alone, bruise photographed.',
  });
  await expect(page.getByText('Total notes count: 1')).toBeVisible();
  await page.getByRole('tab', { name: 'Assessments' }).click();
  // CW-ASMT-010: the child and the safety threats observed are required.
  await page.getByLabel('Child (required)', { exact: true }).selectOption({ label: `Avery ${family}` });
  await page.getByLabel('Child lacks adequate supervision').check();
  await page.getByLabel('Safety decision (required)').selectOption('safe-with-plan');
  await page.getByLabel('Safety plan summary').fill('SYN: grandparent supervises contact');
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Assessment submitted to your supervisor.')).toBeVisible();
  await page.getByLabel('Instrument').selectOption('risk');
  await page.getByLabel('Number of prior reports (required)').fill('0');
  await page.getByLabel('Age of youngest child (years) (required)').fill('2');
  await page.getByLabel('Risk level (required)').selectOption('moderate');
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Assessment submitted to your supervisor.')).toBeVisible();
  await shot(page, '08-case-360');
});

test('stage 5: supervisor approves both assessments from the queue', async ({ browser }) => {
  const page = await signIn(browser, 'syn.supervisor');
  await page.goto('/app/work/approvals');
  // Increment 83: the approval queue is a paged grid; find the item with the search first.
  await page.getByRole('searchbox', { name: 'Search Approvals' }).fill(caseNumber);
  await shot(page, '09-approval-queue');
  const buttons = page.getByRole('button', {
    name: new RegExp(`^Approve (Safety|Risk) assessment · ${caseNumber}$`),
  });
  await expect(buttons).toHaveCount(2);
  for (let left = 2; left > 0; left--) {
    await buttons.first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
    // Wait for the decided item to leave the queue before taking the next one.
    await expect(buttons).toHaveCount(left - 1);
  }
});

test('stages 8–10: findings and completion request; supervisor approves completion', async ({ browser }) => {
  const worker = await signIn(browser, 'syn.caseworker');
  await worker.goto(caseUrl);
  // Increment 103 (CJAMS SUMMARY tab): the intake on the case.
  await worker.getByRole('tab', { name: 'Summary', exact: true }).click();
  await expect(worker.getByText('Danger to worker')).toBeVisible();
  await worker.getByRole('tab', { name: 'Allegations and findings' }).click();
  // Increment 153 (CJAMS): choosing the finding opens its pop-up; SAVE records it with its elements.
  await worker.getByLabel('Findings', { exact: true }).selectOption('indicated');
  const pop = worker.getByRole('dialog', { name: 'PHYSICAL ABUSE INDICATED' });
  await pop.getByRole('radio', { name: 'Harm', exact: true }).check();
  await pop
    .getByLabel(/How the evidence meets each element/)
    .fill('SYN: injuries consistent with the report; caregiver statement inconsistent.');
  await pop.getByRole('button', { name: 'Save' }).click();
  await expect(worker.getByText('Investigation findings saved successfully!')).toBeVisible();
  await worker.getByRole('tab', { name: 'Completion' }).click();
  await shot(worker, '10-completion-checklist');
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
  // Increment 153 (CJAMS Status/Disposition): Status * defaults to Completed; Disposition * is chosen.
  await expect(worker.locator('#cp-status')).toHaveValue('completed');
  await worker.getByLabel(/^Disposition/).selectOption('recommend-for-closure');
  await worker.getByRole('button', { name: 'Request completion' }).last().click();
  await expect(worker.getByText(/Completion requested/).first()).toBeVisible();
  await expect(worker.getByText('Accepted / Recommend for closure')).toBeVisible();
  const sup = await signIn(browser, 'syn.supervisor');
  await sup.goto('/app/work/approvals');
  // Increment 83: the approval queue is a paged grid; find the item with the search first.
  await sup.getByRole('searchbox', { name: 'Search Approvals' }).fill(caseNumber);
  await sup.getByRole('button', { name: `Approve Case completion · ${caseNumber}` }).click();
  await sup.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(sup.getByText(/^Approved: Case completion/)).toBeVisible();
  // Increment 101: the worker prepares the finding notices on the completed case.
  await worker.reload();
  await worker.getByRole('button', { name: 'Prepare the notices' }).click();
  await expect(worker.getByText('Notices prepared.')).toBeVisible();
  await expect(worker.getByText('Notice of child protective services finding').first()).toBeVisible();
});

test('stages 11–12: supervisor assigns the appeal; appeal worker decides', async ({ browser }) => {
  const sup = await signIn(browser, 'syn.supervisor');
  await sup.goto(caseUrl);
  await sup.getByRole('tab', { name: 'Appeal' }).click();
  await sup.getByLabel('Appeal worker').selectOption({ label: 'SYN Appeal Worker' });
  await sup.getByLabel('Appellant').fill(`SYN Jordan ${family}`);
  await sup.getByLabel('Grounds').fill('SYN: disputes the indicated finding');
  await sup.getByRole('button', { name: 'Assign appeal' }).click();
  await expect(sup.getByText('Appeal assigned.')).toBeVisible();
  const appeal = await signIn(browser, 'syn.appeal');
  await appeal.goto(caseUrl);
  await appeal.getByRole('tab', { name: 'Appeal' }).click();
  // Increment 172 (CJAMS): the appeal is per allegation, stage by stage; the OAH decision changes
  // that allegation's finding; Finalize (Approve) before the appeal is closed.
  await appeal.getByRole('button', { name: 'Appeal', exact: true }).first().click();
  await appeal.locator('summary', { hasText: /Administrative hearing/ }).click();
  await appeal.getByLabel('Administrative Hearing Decision', { exact: true }).selectOption('unsubstantiated');
  await appeal.getByRole('button', { name: 'Save appeal' }).nth(1).click();
  await expect(appeal.getByText('Appeal saved.')).toBeVisible();
  await appeal.getByRole('button', { name: 'Finalize', exact: true }).first().click();
  await appeal.getByRole('button', { name: 'Approve' }).click();
  await expect(appeal.getByText('Appeal finalized successfully.')).toBeVisible();
  await appeal.getByLabel('Overall outcome').selectOption('modified');
  await appeal
    .getByLabel('Reasoning (required)')
    .fill('SYN: new medical evidence supports an accidental injury.');
  await appeal.getByRole('button', { name: 'Close the appeal' }).click();
  await expect(appeal.getByText('Appeal decided.')).toBeVisible();
  await shot(appeal, '11-appeal-decided');
});
