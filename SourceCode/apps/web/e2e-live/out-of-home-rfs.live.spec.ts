import { expect, test } from '@playwright/test';
import { completeNewPerson } from './add-person';
import {
  approveOne,
  caseTab,
  closeOpened,
  localInput,
  PASSWORD,
  randomFamily,
  removalApprover,
  removalTab,
  shot,
  signIn,
} from './live-session';
import { approveLivingArrangements, sendLivingArrangement } from './ooh-entry';
import { rejectRemoval, sendRemovalBlocked, sendSavedRemoval } from './ooh-removal-checks';
import { approveRemovalsOnCase, custodyFrom, recordCitizenship, recordCourtBeforeRemoval } from './ooh-steps';
import { assignLater, chooseSupervisor, pickWorker } from './pick';
import { completeUnsafeSafety } from './ooh-safety-unsafe';

/**
 * Increment 232: the out-of-home live walk, Flow 2 (spec part A, OOH-52): a Request for Services
 * (in-home services) is approved and opens an in-home service case; the family worker's safety
 * assessment on that case is Unsafe and the supervisor accepts it; with no CPS case at all, the worker
 * records citizenship, the court and the B4 removal through its checklist, and the supervisor
 * approves; the child then has the Out of Home program. Synthetic users and data only.
 */
const family = randomFamily();
const child = `Fern ${family}`;
const parent = `Ash ${family}`;
let reportUrl = '';
let caseUrl = '';
let caseNumber = '';

test.afterEach(closeOpened);
test.describe.configure({ mode: 'serial', timeout: 300_000 });
test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

test('flow 2 · 1: a request for services is approved and opens an in-home service case', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  await page.getByLabel('Request for Services', { exact: true }).check();
  await page.getByLabel('Face to Face').check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('other');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('Parent (self-referral)');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.locator('#step-heading')).toContainText('Persons involved');
  for (const [given, dob, role] of [
    ['Fern', '2017-05-05', 'Child'],
    ['Ash', '1986-06-06', 'Parent'],
  ] as const) {
    await page.getByLabel('Given name').fill(given);
    await page.getByLabel('Family name (required)').fill(family);
    await page.getByLabel('Date of birth').fill(dob);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'Create new person' }).click();
    await completeNewPerson(page, role, dob);
    await expect(page.getByRole('button', { name: `Remove ${given} ${family}` })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#step-heading')).toContainText('The request');
  await page
    .getByRole('textbox', { name: /What the caller described/ })
    .fill('SYN: the parent asks for help at home after losing housing.');
  await page.getByRole('textbox', { name: /^History Clearance Information/ }).fill('SYN: no prior services.');
  await page
    .getByRole('group', { name: /Type of request/ })
    .getByLabel('In-home services')
    .check();
  await page
    .getByRole('group', { name: /In-home services sub-type/ })
    .getByLabel('Services to families and children')
    .check();
  await page.getByLabel(/Basis for services/).selectOption('voluntary');
  await page.getByLabel(/Services the family asks for/).fill('SYN: family support and housing help.');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor').first()).toBeVisible();

  const sup = await signIn(browser, 'syn.supervisor');
  await sup.goto(reportUrl);
  await sup.getByLabel(/Approve: open a service case/).check();
  await sup.getByRole('button', { name: 'Record decision' }).click();
  await assignLater(sup);
  await sup.getByRole('button', { name: 'Open the case' }).click();
  await sup.waitForURL(/casework\/cases\//);
  caseUrl = sup.url();
  caseNumber =
    /SVC-\d{2}-\d{5}/.exec((await sup.getByRole('heading', { level: 1 }).textContent()) ?? '')?.[0] ?? '';
  await pickWorker(sup.getByLabel(/Family worker/), 'SYN Case Worker');
  await sup.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(sup.getByText('Family worker assigned.')).toBeVisible();
  await expect(sup.getByText('In-home services case').first()).toBeVisible();
  await shot(sup, 'ooh-rfs-01-in-home-case');
});

test('flow 2 · 2: the safety assessment on the service case is Unsafe and accepted', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  // OOH-6: the result is Unsafe through "Danger cannot be addressed via Safety Plan"; Send lists any
  // missing answer first (ooh-safety-unsafe.ts).
  await completeUnsafeSafety(page, child);
  await shot(page, 'ooh-rfs-02-unsafe');
  await approveOne(await signIn(browser, 'syn.supervisor'), 'Safety Assessment', caseNumber);
});

test('flow 2 · 3: a living arrangement needs no removal; the court; the removal checklist blocks, then sends', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  // B7, OOH-50: "Mother's Home" is a living arrangement with no removal at all; the supervisor approves.
  await expect(
    await sendLivingArrangement(page, caseUrl, {
      child,
      type: 'mothers-home',
      hoursAgo: 30,
      caregiver: parent,
    }),
  ).toHaveCount(0);
  const sup = await signIn(browser, removalApprover());
  await approveLivingArrangements(sup, caseNumber, 1);
  await recordCourtBeforeRemoval(page, caseUrl, {
    children: [child],
    hearingHoursAgo: 1,
    nextHearingInDays: 25,
    custodyFrom: custodyFrom(),
  });
  await removalTab(page, caseUrl, 'Child Removal');
  // Increment 226: the recommendation comes from this case's own safety assessment.
  await expect(page.getByText('Safety assessment recommendation: Unsafe').first()).toBeVisible();
  // OOH-23: without the primary citizenship the checklist blocks; the removal stays a draft.
  await sendRemovalBlocked(
    page,
    caseUrl,
    {
      child,
      caregiver: parent,
      removedAt: localInput(4),
      entry: 'kinship-home',
      circumstances: ['Homelessness', 'Neglect'],
      efforts: ['Family Preservation Services', 'Relative Search'],
    },
    'Primary citizenship required',
  );
  await shot(page, 'ooh-rfs-03-checklist');
  await recordCitizenship(page, caseUrl, child);
  await sendSavedRemoval(page, caseUrl, child);
  // OOH-24: REJECT needs a comment and returns the removal to the worker, who sends it again.
  await rejectRemoval(sup, page, caseUrl, child);
  await sendSavedRemoval(page, caseUrl, child);
  await approveRemovalsOnCase(sup, caseUrl, 1);
  await caseTab(page, caseUrl, 'Overview');
  await expect(
    page.getByRole('table', { name: 'Program assignments' }).getByRole('row').filter({ hasText: child }),
  ).toContainText('Out of Home');
  await shot(page, 'ooh-rfs-04-in-care');
});
