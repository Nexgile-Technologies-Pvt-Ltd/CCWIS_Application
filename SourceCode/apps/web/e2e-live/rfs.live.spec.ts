import { assignLater, chooseSupervisor, pickWorker } from './pick';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { completeNewPerson } from './add-person';
import { visitationPlan } from './ooh-services';

/** Every signed-in context, closed after each test so open pages do not pile up over the run. */
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});

/**
 * Request for services through the real UI on localhost (increment 7): the intake worker records the
 * request; the supervisor approves it and assigns a family worker; the worker builds the service plan;
 * the supervisor approves the plan; the worker closes the case and the supervisor approves closure.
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
  const page = await context.newPage();
  await page.goto('/app/home');
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#kc-login').click();
  await page.waitForURL(/localhost:4200\/app\//);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  return page;
}

/** A local calendar day, days from today, as yyyy-mm-dd. */
const isoDay = (days: number) => {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

async function approveOne(page: Page, kind: string): Promise<void> {
  await page.goto('/app/work/approvals');
  // Increment 83: the approval queue is a paged grid; find the item with the search first.
  await page.getByRole('searchbox', { name: 'Search Approvals' }).fill(caseNumber);
  const button = page.getByRole('button', { name: new RegExp(`^Approve ${kind}.* · ${caseNumber}$`) });
  await expect(button).toHaveCount(1);
  await button.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(button).toHaveCount(0);
}

test.describe.configure({ mode: 'serial' });
test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

test('RFS stage 1: the intake worker records a request for services', async ({ browser }) => {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  // Increment 190 (ROA-1): the CJAMS purpose label.
  await page.getByLabel('Request for Services', { exact: true }).check();
  await page.getByLabel('Face to Face').check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('other');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('Parent (self-referral)');
  // Increment 98 (CJAMS): a quick person card noted on the call, found on the next step.
  await page.getByLabel('First name on the card (required)').fill('Jamie');
  await page.getByLabel('Last name on the card (required)').fill(family);
  await page.getByLabel('Role in the report (required)').selectOption('child');
  await page.getByRole('button', { name: 'Add quick person card' }).click();
  await expect(page.getByText(`Jamie ${family}`, { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.locator('#step-heading')).toContainText('Persons involved');
  // Increment 102 (CJAMS intake Document tab; a tab since increment 113): a referral letter filed on the report.
  await page.getByRole('tab', { name: 'Documents' }).click();
  // Increment 141: the shared upload dialog.
  await page.getByRole('button', { name: 'Upload a document' }).click();
  const upload = page.getByRole('dialog', { name: 'Upload a document' });
  await upload.getByLabel('File (required)').setInputFiles({
    name: 'syn-referral.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\nSYN referral letter\n%%EOF\n'),
  });
  await upload.getByLabel('Title (required)').fill('SYN referral letter');
  await upload.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByText('Document uploaded and checked.')).toBeVisible();
  await page.getByRole('tab', { name: 'Persons involved' }).click();
  for (const [given, dob, role] of [
    ['Jamie', '2015-07-07', 'Child'],
    ['Casey', '1987-02-02', 'Parent'],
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
  await expect(page.locator('#step-heading')).toContainText('The request');
  await page
    .getByRole('textbox', { name: /What the caller described/ })
    .fill('SYN: help at home after a school exclusion.');
  // Increment 148 (CJAMS): the History Clearance Information is required for RFS.
  await page
    .getByRole('textbox', { name: /^History Clearance Information/ })
    .fill('SYN: no prior in-home services.');
  // Increment 87 (CJAMS): request types are checkboxes; In-home services opens its sub-types.
  await page
    .getByRole('group', { name: /Type of request/ })
    .getByLabel('In-home services')
    .check();
  await page
    .getByRole('group', { name: /In-home services sub-type/ })
    .getByLabel('Services to families and children')
    .check();
  // Increment 123: consolidated services sets the case's sub-program (intake.sub-program-map).
  await page
    .getByRole('group', { name: /In-home services sub-type/ })
    .getByLabel('Consolidated services')
    .check();
  await page.getByLabel(/Basis for services/).selectOption('voluntary');
  await page.getByLabel(/Services the family asks for/).fill('SYN: family support and a parenting group.');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.locator('#intake-panel').getByText('At least one family member recorded')).toBeVisible();
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor').first()).toBeVisible();
});

test('RFS stage 2: the supervisor approves and assigns the family worker', async ({ browser }) => {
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
  await expect(page.getByRole('heading', { name: 'Assign a family worker' })).toBeVisible();
  await pickWorker(page.getByLabel(/Family worker/), 'SYN Case Worker');
  await page.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByText('Family worker assigned.')).toBeVisible();
  await expect(page.getByText(/In-home services period ends/)).toBeVisible();
  await expect(page.getByText('Consolidated services').first()).toBeVisible();
  await shot(page, 'rfs-01-assigned');
});

test('RFS stage 4: the family worker builds the service plan and sends it', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await page.getByRole('tab', { name: 'Service plan' }).click();
  // Increment 151 (CJAMS Add Service Plan): name, start, end and persons benefiting.
  await page.getByRole('button', { name: 'Add service plan' }).click();
  await expect(page.getByText('Please fill CANS-F/CANS assessment').first()).toBeVisible();
  await page.getByLabel(/^Service Plan Name/).fill(`${family} Family Service Plan`);
  await page.getByLabel(/^Start Date/).fill(isoDay(0));
  await page.getByLabel(/^End Date/).fill(isoDay(180));
  await page
    .getByRole('group', { name: /^Persons Benefiting/ })
    .getByLabel(`Casey ${family}`)
    .check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Service plan created successfully.')).toBeVisible();
  // Increment 151: the goal from the CJAMS goal list, with a status.
  await page
    .getByLabel(/^Select the goal/)
    .selectOption({ label: 'Youth physical and mental health needs are met' });
  await page.locator('#ng-st').selectOption('in-progress');
  // Increment 236 (B12): the goal is saved with the save icon.
  await page.getByRole('button', { name: 'Save goal' }).click();
  await expect(page.getByText('Goal added.')).toBeVisible();
  // Increment 236 (B12): ADD OBJECTIVE with its Status.
  await page.getByRole('button', { name: /^Add objective/ }).click();
  const objective = page.getByRole('group', { name: /^New objective under/ });
  await objective.getByLabel(/^Objective/).fill('SYN: calmer evenings at home');
  await objective.getByLabel(/^Status/).selectOption('in-progress');
  await objective.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByText('Objective added.')).toBeVisible();
  // Increment 123 (CJAMS Add Action): persons benefiting, the person responsible and the dates.
  // Increment 236 (B12): the B12 labels, Status*, and the toast.
  const action = page.getByRole('group', { name: /^New action under/ });
  await action.getByLabel(/^Action Name/).fill('SYN: attend a weekly parenting group');
  await action.getByLabel(/^Person Responsible/).selectOption({ label: `Casey ${family}` });
  await action.getByLabel(/^Start Date/).fill(isoDay(0));
  await action.getByLabel(/^End Date/).fill(isoDay(90));
  await action.getByLabel(/^Status/).selectOption('in-progress');
  await action
    .getByRole('group', { name: /^Persons Benefiting/ })
    .getByLabel(`Jamie ${family}`)
    .check();
  await action.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByText('Action is created successfully')).toBeVisible();
  await expect(page.getByRole('cell', { name: `Casey ${family}` }).first()).toBeVisible();
  // Increment 123 (rfs.service-plan v2): the candidacy for each child is the submit check.
  // Increment 151 (CJAMS candidacy): an explicit Yes/No, the criteria and EBP Referral Made?.
  // Increment 236 (B12): the candidacy grid.
  await page.getByLabel('Traditional eligibility').check();
  await page.getByLabel(`Determination for Jamie ${family}`).selectOption('yes');
  await page.getByLabel('Prior Child Welfare Experience').check();
  await page.getByLabel(/^EBP Referral Made\?/).selectOption('no');
  await page.getByRole('button', { name: `Save candidacy for Jamie ${family}` }).click();
  await expect(page.getByText('Candidacy saved.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Service plan versions' })).toBeVisible();
  await shot(page, 'rfs-02-plan');
  // Increment 236 (B12): the paper plane and the routing grid.
  await page.getByRole('button', { name: /^Send SPLAN- .* to supervisor$/ }).click();
  await page.getByRole('dialog', { name: 'Send to supervisor' }).getByRole('radio').first().check();
  await page
    .getByRole('dialog', { name: 'Send to supervisor' })
    .getByRole('button', { name: 'Send' })
    .click();
  await expect(page.getByText('Service plan sent to your supervisor.')).toBeVisible();
  const sup = await signIn(browser, 'syn.supervisor');
  await approveOne(sup, 'Service plan v1');
});

test('RFS stage 7: closure record, closure request and approval', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await expect(page.getByText('Approved').first()).toBeVisible();
  // Increment 104 (CJAMS Contacts sub-tabs): a resource consult review.
  await page.getByRole('tab', { name: 'Contacts', exact: true }).click();
  await page.getByRole('tab', { name: /^Resource consult review/ }).click();
  const consult = page.getByRole('group', { name: 'Resource consult review' });
  await consult.getByRole('textbox', { name: 'Name (required)' }).fill('SYN consult');
  await consult.getByRole('combobox', { name: 'User type (required)' }).selectOption('resource-consultant');
  await consult.getByRole('textbox', { name: 'Review date (required)' }).fill('2026-10-16');
  await consult
    .getByRole('textbox', { name: 'Meeting notes (required)' })
    .fill('SYN: parenting resources discussed.');
  await page.getByRole('button', { name: 'Record the resource consult review' }).click();
  await expect(page.getByText('Resource consult review recorded.')).toBeVisible();
  // Increment 95 (CJAMS): a signature on the approved version and a visitation plan.
  await page.getByRole('tab', { name: 'Service plan' }).click();
  await page.getByLabel(/^Signer/).selectOption('parent');
  await page.getByLabel(/^Name/).fill('SYN Parent');
  await page.getByLabel(/^How/).selectOption('refused');
  await page.getByRole('button', { name: 'Record the signature' }).click();
  await expect(page.getByText('Signature recorded.')).toBeVisible();
  // Increment 237 (B12, OOH-39): the visitation plan form (Add visitation plan, Client, dates, Save).
  await visitationPlan(page, caseUrl, `Jamie ${family}`);
  // Increment 96: the Assessments tab offers the agency's in-home templates.
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await expect(page.getByLabel('Assessment to complete')).toContainText('Safety Assessment');
  // Increment 124: the SAFE-C is due 7 working days after the case start; a draft is saved for later.
  await expect(page.getByRole('list', { name: 'Due' })).toContainText(/Due by/);
  await page.getByLabel('Assessment to complete').selectOption('safe-c');
  await page.locator('#ca-c').selectOption({ label: `Jamie ${family}` });
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByText('Assessment saved as a draft.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
  // Increment 93 (CJAMS): the service agreement, approved by the supervisor. Increment 156: ADD
  // AGREEMENT, Family Member*, Select Supervisor* (the case supervisor), SEND FOR APPROVAL in one step.
  await page.getByRole('tab', { name: 'Service agreement' }).click();
  await page.getByRole('button', { name: 'Add agreement' }).click();
  await page.getByLabel('Signature obtained').check();
  await page.getByLabel(/Signed date/).fill('2026-10-15');
  await page
    .getByRole('group', { name: /^Family member/ })
    .getByRole('checkbox')
    .first()
    .check();
  await page
    .getByLabel(/Why the family came to the attention/)
    .fill('SYN: the school asked for help after an exclusion.');
  await page.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText('Agreement sent for approval.')).toBeVisible();
  const agreementSup = await signIn(browser, 'syn.supervisor');
  await approveOne(agreementSup, 'Service agreement');
  // The service log, with its actual dates, and everyone on the case confirmed (closure checklist).
  // Increment 237 (B13, OOH-41): an agency-provided (unpaid) service, with its actual dates.
  await page.getByRole('tab', { name: 'Service log' }).click();
  await page.getByRole('group', { name: 'Services' }).getByLabel('Agency provided (unpaid)').check();
  await page.getByRole('button', { name: 'New service' }).click();
  await page.locator('#sl-svc').fill('SYN parenting group');
  await page.locator('#sl-freq').fill('Weekly');
  await page.locator('#sl-dur').fill('Two hours');
  await page.locator('#sl-es').fill('2026-10-01');
  await page.locator('#sl-ee').fill('2026-10-14');
  await page.locator('#sl-as').fill('2026-10-02');
  await page.locator('#sl-ae').fill('2026-10-14');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Service added.').first()).toBeVisible();
  await expect(page.getByRole('cell', { name: 'SYN parenting group', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Overview' }).click();
  // Wait for the household to render before counting who is left to confirm.
  await expect(page.getByRole('button', { name: /^Confirm/ }).first()).toBeVisible();
  for (let i = await page.getByRole('button', { name: /^Confirm/ }).count(); i > 0; i--) {
    await page
      .getByRole('button', { name: /^Confirm/ })
      .first()
      .click();
    await expect(page.getByRole('button', { name: /^Confirm/ })).toHaveCount(i - 1);
  }
  // Increment 156 (CJAMS DECISION tab): ADD, Status/Decision, SAVE, the Case Closure Checklist and
  // CONFIRM CLOSURE; the case stays "Open"; the supervisor approves on the tab; RE-OPEN CASE.
  await page.getByRole('tab', { name: 'Closure' }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('#sd-status').selectOption('closed');
  await page.locator('#sd-dec').selectOption('close-case');
  await page.getByLabel('Review comments').fill('SYN: the family worked well with the worker.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Case Closure Checklist' })
    .getByRole('button', { name: 'Confirm closure' })
    .click();
  await expect(page.getByText('Disposition updated successfully.')).toBeVisible();
  await expect(page.getByText('Open / In progress')).toBeVisible();
  const sup = await signIn(browser, 'syn.supervisor');
  await sup.goto(caseUrl);
  await sup.getByRole('tab', { name: 'Closure' }).click();
  await sup.getByRole('radio', { name: 'Approve' }).check();
  await sup.getByRole('button', { name: 'Submit' }).click();
  await expect(sup.getByText('Case closed.')).toBeVisible();
  await expect(sup.getByText(/^Closed \/ Close/)).toBeVisible();
  await expect(sup.getByRole('heading', { name: 'Re-open case' })).toBeVisible();
  await shot(sup, 'rfs-03-closed');
});
