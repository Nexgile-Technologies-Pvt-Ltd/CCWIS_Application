import { assignInDialog, chooseSupervisor } from './pick';
import { completeSdm } from './sdm';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { completeNewPerson } from './add-person';

/** Every signed-in context, closed after each test so open pages do not pile up over the run. */
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});

/**
 * Substance-exposed newborn through the real UI on localhost (increment 17; increment 174, CJAMS SEN
 * document and regression suite "Risk of Harm" TC_001): a CPS intake with the newborn flagged in the
 * profile; the screening tool ticks Substance Exposed Newborn; screen in opens the SEN service case;
 * the PADS assessment is approved, then the eight-section Plan of Safe Care is sent to a chosen
 * supervisor and approved. Synthetic users; the password comes from the local .env file.
 */
const PASSWORD = process.env['DEV_USER_PASSWORD'] ?? '';
const SHOTS = process.env['LIVE_SHOTS'] ?? 'test-results/live';
const family = Array.from({ length: 8 }, (_, i) =>
  String.fromCharCode((i === 0 ? 65 : 97) + Math.floor(Math.random() * 26)),
).join('');
let reportUrl = '';
let caseUrl = '';
let caseNumber = '';

/**
 * Increment 206: the Caregiver Substance Use Screening (stepper form): the client on step 2, the 13
 * Part I items on step 3 (item 3 Yes, so a referral is recommended); the other steps are optional.
 */
async function fillCaregiverScreening(page: Page, client: string): Promise<void> {
  const next = () =>
    page.getByRole('region', { name: 'Form actions' }).getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('navigation', { name: 'Form steps' })).toBeVisible({ timeout: 15_000 });
  await next();
  await page.getByRole('button', { name: 'Add client' }).click();
  await page
    .getByRole('group', { name: /^Client 1/ })
    .getByRole('combobox')
    .first()
    .selectOption({ label: client });
  await next();
  for (let i = 1; i <= 13; i++)
    await page
      .getByRole('group', { name: new RegExp(`^${i}\\. `) })
      .getByLabel(i === 3 ? 'Yes' : 'No', { exact: true })
      .check();
  await expect(
    page.getByRole('group', { name: 'Referral' }).getByRole('radio', { name: /recommended/ }),
  ).toBeChecked();
}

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

test('SEN 1: a CPS intake with the newborn flagged; the screening tool ticks SEN itself', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  // Increment 173 (CJAMS SEN document): the purpose is always Child Protective Services.
  await page.getByLabel('Face to Face', { exact: true }).check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('medical');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('Hospital social worker');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  const born = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
  for (const [given, dob, role, sen] of [
    ['Robin', born, 'Alleged victim', true],
    ['Kai', '1994-05-05', 'Alleged maltreator', false],
  ] as const) {
    await page.getByLabel('Given name').fill(given);
    await page.getByLabel('Family name (required)').fill(family);
    await page.getByLabel('Date of birth').fill(dob);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'Create new person' }).click();
    await completeNewPerson(page, role, dob, { sen });
    await expect(page.getByRole('button', { name: `Remove ${given} ${family}` })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/^Date of the alleged incident/).fill(born);
  await page.getByLabel(/^Where it happened/).fill('SYN Regional Hospital');
  await page
    .getByLabel('What the reporter described (required)')
    .fill('SYN narrative: positive toxicology screen at birth.');
  await page.getByRole('textbox', { name: /^History Clearance Information/ }).fill('Not Available');
  await page.getByRole('button', { name: 'Save narrative' }).click();
  await page.getByLabel('Maltreatment type').selectOption('risk-of-harm');
  await page.getByLabel('Alleged victim').selectOption({ label: `Robin ${family}` });
  await page.getByLabel('Alleged maltreator').selectOption({ label: `Kai ${family}` });
  await page.getByRole('button', { name: 'Add allegation' }).click();
  await expect(page.getByText('Allegation added.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#step-heading')).toContainText('Screening');
  // CJAMS suite r15: "Substance Exposed Newborn" is ticked and read-only.
  await expect(page.getByLabel('Substance Exposed Newborn')).toBeChecked();
  await expect(page.getByLabel('Substance Exposed Newborn')).toBeDisabled();
  await completeSdm(page, '');
  await shot(page, 'sen-01-screening');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Submit for screening' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor')).toBeVisible();
});

test('SEN 2: screen in opens the SEN service case; the alert on opening it', async ({ browser }) => {
  const page = await signIn(browser, 'syn.supervisor');
  await page.goto(reportUrl);
  await expect(page.getByLabel('Pathway')).toHaveValue('roh');
  await page.getByRole('button', { name: 'Record decision' }).click();
  await assignInDialog(page);
  await expect(page.getByText('Case assigned successfully!')).toBeVisible();
  await page.getByRole('button', { name: 'Open the case' }).click();
  await page.waitForURL(/casework\/cases\//);
  caseUrl = page.url();
  caseNumber =
    /SVC-\d{2}-\d{5}/.exec((await page.getByRole('heading', { level: 1 }).textContent()) ?? '')?.[0] ?? '';
  await expect(page.getByText('Substance-exposed newborn service case').first()).toBeVisible();
  await expect(page.getByText(/is added as an Active Substance Exposed Newborn client/)).toBeVisible();
  // The Case notifications panel may show its own OK; close the SEN alert's.
  await page
    .getByRole('status')
    .filter({ hasText: /is added as an Active Substance Exposed Newborn client/ })
    .getByRole('button', { name: 'OK', exact: true })
    .click();
});

test('SEN 3: the PADS assessment, then the eight-section Plan of Safe Care, approved', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  // CJAMS: a POSC can be created only after the PADS assessment is completed (approved).
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Assessment to complete').selectOption('pads');
  await fillCaregiverScreening(page, `Kai ${family}`);
  await page
    .getByRole('region', { name: 'Form actions' })
    .getByRole('button', { name: 'Send to the supervisor' })
    .click();
  const sup = await signIn(browser, 'syn.supervisor');
  await approveOne(sup, 'Caregiver Substance Use Screening');
  await page.reload();
  await page.getByRole('tab', { name: 'Plan of Safe Care' }).click();
  await page.getByLabel(/^Newborn/).selectOption({ label: `Robin ${family}` });
  await page.getByRole('button', { name: 'Create Plan of Safe Care (POSC)' }).click();
  await expect(page.getByText('Plan of Safe Care started.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel("Local agency worker's name")).not.toHaveValue('');
  await page.getByRole('button', { name: 'Add New Member' }).nth(1).click();
  await page
    .getByLabel(/Select Family Member \/ Client/)
    .first()
    .selectOption({ label: `Kai ${family}` });
  await page
    .getByLabel(/Newborn Health Needs and Referrals/)
    .first()
    .fill('SYN: paediatric follow-up.');
  await page.getByLabel(/Service Status Decision/).selectOption({ index: 1 });
  await page.getByLabel(/Local Agency Worker Date/).fill(new Date().toISOString().slice(0, 10));
  const pad = page.getByLabel('Local agency worker signature drawing area');
  const box = await pad.boundingBox();
  if (box) {
    await page.mouse.move(box.x + 20, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 60);
    await page.mouse.up();
  }
  await page.getByRole('button', { name: 'Save the plan' }).click();
  await expect(page.getByText('Plan of Safe Care saved.')).toBeVisible();
  await page.getByLabel('Send for approval to').selectOption({ label: 'SYN Case Supervisor' });
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(
    page.getByText('Safe care plan request has been submitted to the supervisor successfully.'),
  ).toBeVisible();
  await expect(page.getByText('Review').first()).toBeVisible();
  await approveOne(sup, 'Plan of Safe Care');
  await shot(sup, 'sen-02-posc-approved');
});
