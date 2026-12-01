import { expect, test } from '@playwright/test';
import { assignFromInbox, connectNewServiceCase, requestCaseConnect } from './case-connect-steps';
import { findings, initialFaceToFace, mfira, recordMaltreatment, safeC } from './cps-ir-video-case';
import { evidence, familyOf, intakeContactAndPersons, WITH_FIXES } from './cps-ir-video-steps';
import { agencyDay, approveOne, closeOpened, PASSWORD, randomFamily, signIn } from './live-session';
import { assignInDialog, chooseSupervisor } from './pick';
import { completeSdm } from './sdm';

/**
 * Demo validation 2026-11-06: the whole of video 1 "CW - CPS IR" through the real UI on localhost,
 * in the video's order. The intake worker records the report (contact details, reporter, three
 * persons, relationships, narrative and history clearance, the neglect allegations, the SDM,
 * Decision: Status Review, recommendation Screen In) and submits it to the supervisor; the
 * supervisor approves and assigns; the caseworker works the case (Summary, Persons, a contact note,
 * SAFE-C and MFIRA); the supervisor accepts both; Case Connect opens and assigns the service case;
 * the caseworker records the maltreatment, the Neglect Indicated finding and completes the
 * investigation ("Recommend for Transfer"); the supervisor approves the closure. Evidence goes to
 * LIVE_SHOTS. Synthetic users and data only.
 */
const name = randomFamily();
const f = familyOf(name);
let reportUrl = '';
let reportNumber = '';
let caseUrl = '';
let caseNumber = '';

test.afterEach(closeOpened);
test.describe.configure({ mode: 'serial' });
test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

test('1 · intake worker: the CPS report from contact details to Submit for approval (v1 00m–21m)', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.intake');
  await evidence(page, '00-intake-home');
  await intakeContactAndPersons(page, name, f);
  reportUrl = page.url().split('?')[0] ?? '';
  reportNumber =
    /IR-\d{2}-\d{5}/.exec(
      (await page.getByRole('region', { name: 'Contact details' }).textContent()) ?? '',
    )?.[0] ?? '';
  expect(reportNumber).not.toBe('');
  // Narrative: incident details, the narrative and the History Clearance Information (rich text).
  await page.getByRole('tab', { name: /^Narrative and allegations/ }).click();
  await page.getByLabel(/^Date of the alleged incident/).fill('2026-11-01');
  await page.getByLabel(/^Where it happened/).fill('SYN child residence');
  await page
    .getByLabel('What the reporter described (required)')
    .fill('SYN narrative: the children were left without supervision overnight.');
  await page
    .getByRole('textbox', { name: /^History Clearance Information/ })
    .fill('SYN: no prior CPS history found.');
  await page.getByRole('button', { name: 'Save narrative' }).click();
  for (const [i, victim] of [f.child, f.sibling].entries()) {
    await page.getByLabel('Maltreatment type').selectOption('neglect');
    await page.getByLabel('Alleged victim').selectOption({ label: victim });
    await page.getByLabel('Alleged maltreator').selectOption({ label: f.mother });
    await page.getByRole('button', { name: 'Add allegation' }).click();
    await expect(page.getByText('Allegation added.')).toBeVisible();
    // The report reloads after each add (its version moves on); wait for the count before the next step.
    await expect(page.getByRole('button', { name: 'Remove allegation' })).toHaveCount(i + 1);
  }
  await evidence(page, '03-intake-narrative');
  // SDM (v1 @15m42s–19m58s): the neglect item, the response time decision, the CPS response type.
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#step-heading')).toContainText('Screening');
  await completeSdm(page, 'Inadequate supervision');
  await evidence(page, '04-intake-sdm');
  // Decision (v1 @20m06s): Status Review, intake recommendation Screen In, then the Supervisor List.
  await page.getByRole('tab', { name: 'Decision', exact: true }).click();
  await expect(page.getByLabel('Status (required)')).toHaveValue('review');
  const recommendation = page.getByRole('combobox', { name: /^Intake recommendation, / });
  await recommendation.selectOption('screen-in');
  await evidence(page, '05-intake-decision');
  await page.getByRole('button', { name: 'Submit for screening' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor')).toBeVisible();
  // My Intakes › Pending (v1 @20m50s): the report is pending approval.
  await page.goto('/app/intake');
  await evidence(page, '06-my-intakes-pending');
});

test('2 · supervisor: Intake Referrals, approve, the case is created and assigned (v1 21m–24m)', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.supervisor');
  await expect(page.getByText('Loading your workspace…')).toBeHidden({ timeout: 30_000 });
  await evidence(page, '07-supervisor-home');
  // Video 1 f0066: Intake Referrals › Pending review lists the report with its time left.
  await page.goto('/app/intake');
  await page.getByRole('tab', { name: 'Waiting for screening' }).click();
  await expect(page.getByRole('link', { name: reportNumber }).first()).toBeVisible();
  await evidence(page, '07a-intake-referrals');
  await page.goto(reportUrl);
  await expect(page.locator('#step-heading')).toHaveText('Decision');
  if (WITH_FIXES) {
    // Video 1 f0070: the Submission History shows the worker's Status.
    await page.getByRole('tab', { name: 'History', exact: true }).click();
    await expect(
      page
        .getByRole('table', { name: /history/i })
        .getByText('Review')
        .first(),
    ).toBeVisible();
    await page.getByRole('tab', { name: 'Decision', exact: true }).click();
  }
  await page.getByLabel('Pathway').selectOption('ir');
  await page.getByLabel('Note to the record').fill('SYN: neglect of two children; investigation.');
  await evidence(page, '08-supervisor-decision');
  await page.getByRole('button', { name: 'Record decision' }).click();
  await assignInDialog(page);
  await expect(page.getByText('Case assigned successfully!')).toBeVisible();
  await page.getByRole('button', { name: 'Open the case' }).click();
  await page.waitForURL(/investigation\/cases\//);
  caseUrl = page.url();
  caseNumber =
    /CPS-\d{2}-\d{5}/.exec(
      (await page
        .getByText(/^Case CPS-/)
        .first()
        .textContent()) ?? '',
    )?.[0] ?? '';
  expect(caseNumber).not.toBe('');
});

test('3 · caseworker: My IR Cases, the case, Summary and Persons (v1 24m–28m)', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  // Video 1 f0074: My IR Cases on the caseworker dashboard (the list is capped; older walks fill it).
  await expect(page.getByText('Loading your workspace…')).toBeHidden({ timeout: 30_000 });
  await evidence(page, '08a-caseworker-home-my-ir-cases');
  await page.goto(caseUrl);
  await page.getByRole('button', { name: 'Accept the case' }).click();
  await expect(page.getByText('Case accepted.')).toBeVisible();
  await evidence(page, '09-case-banner');
  for (const tab of ['Summary', 'Household', 'Screening tool', 'Assignments', 'Assessments']) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await evidence(page, `10-case-${tab.toLowerCase().replace(/\W+/g, '-')}`);
  }
});

test('4 · caseworker: the initial face to face, SAFE-C and MFIRA (v1 37m–55m)', async ({ browser }) => {
  test.slow();
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await initialFaceToFace(page, f);
  // Video 1 f0144: the response timer is met once the household has been seen face to face.
  await expect(page.getByText(/^Met/).first()).toBeVisible();
  await safeC(page, f);
  await mfira(page, f);
});

test('5 · supervisor: Approval Inbox › Assessments pending approval, both accepted (v1 55m–58m)', async ({
  browser,
}) => {
  const sup = await signIn(browser, 'syn.supervisor');
  await sup.goto('/app/work/approvals');
  // Video 1 f0216: ASSESSMENTS PENDING APPROVAL with this case's two items.
  await sup.getByRole('searchbox', { name: 'Search Approvals' }).fill(caseNumber);
  await expect(sup.getByRole('button', { name: /^Approve (Safety|Family Risk) Assessment · / })).toHaveCount(
    2,
  );
  await evidence(sup, '15-approval-inbox');
  await approveOne(sup, 'Safety Assessment', caseNumber);
  // Video 1 f0221: the MFIRA is reviewed on the case (Assessment Status Accepted, Supervisor Reviewed Date
  // required); the queue's Approve says so ("open the assessment on the case to review it").
  await sup.goto(caseUrl);
  await sup.getByRole('tab', { name: 'Assessments', exact: true }).click();
  const grid = sup.getByRole('table', { name: 'Assessments on this case' });
  await grid
    .getByRole('button', { name: /^View Family Risk Assessment/ })
    .first()
    .click();
  const review = sup.getByRole('form', { name: 'Supervisor review' });
  await review.getByRole('radio', { name: 'Accepted' }).check();
  await review.getByLabel(/^Supervisor Reviewed Date/).fill(agencyDay());
  await evidence(sup, '15a-mfira-supervisor-review');
  await review.getByRole('button', { name: 'Submission' }).click();
  await expect(grid.getByRole('row', { name: /Family Risk Assessment.*Approved/ })).toBeVisible();
  await expect(grid.getByRole('row', { name: /Safety Assessment.*Approved/ })).toBeVisible();
});

test('6 · Case Connect: requested, the service case created and assigned (v1 58m–61m)', async ({
  browser,
}) => {
  const worker = await signIn(browser, 'syn.caseworker');
  await requestCaseConnect(worker, caseUrl);
  const sup = await signIn(browser, 'syn.supervisor');
  const connected = await connectNewServiceCase(sup, caseNumber);
  await connected.dialog.getByRole('button', { name: 'Yes, go and assign' }).click();
  await sup.waitForURL(/\/app\/home\?inbox=service/);
  await assignFromInbox(sup, connected.caseNumber);
  await worker.goto(caseUrl);
  // Video 1 f0240: "Case Connected : <service case>" replaces the Case Connect button.
  await expect(worker.getByRole('link', { name: `Service case ${connected.caseNumber}` })).toBeVisible();
  await evidence(worker, '16-case-connected');
});

test('7 · caseworker: maltreatment, findings, Complete Investigation, Recommend for Transfer (v1 62m–69m)', async ({
  browser,
}) => {
  test.slow();
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  await recordMaltreatment(page, WITH_FIXES);
  await findings(page);
  // Video 1 f0262: the Review Checklist needs everyone confirmed.
  // CW-ASMT-006: people are confirmed in Overview > Household (no longer from the rail).
  await page.getByRole('tab', { name: 'Household', exact: true }).click();
  const confirm = page.getByRole('button', { name: /^Confirm / });
  for (let n = await confirm.count(); n > 0; n--) {
    await confirm.first().click();
    await expect(confirm).toHaveCount(n - 1);
  }
  await page.getByRole('tab', { name: 'Completion', exact: true }).click();
  await expect(page.locator('#cp-status')).toHaveValue('completed');
  await page.getByLabel(/^Disposition/).selectOption('recommend-for-transfer');
  await evidence(page, '19-completion-checklist');
  await page.getByRole('button', { name: 'Request completion' }).last().click();
  await expect(page.getByText('Accepted / Recommend for Transfer')).toBeVisible();
});

test('8 · supervisor: Disposition review approved; the case is Completed (v1 69m–70m)', async ({
  browser,
}) => {
  const sup = await signIn(browser, 'syn.supervisor');
  await approveOne(sup, 'Case completion', caseNumber);
  await sup.goto(caseUrl);
  await expect(sup.getByText('Completed / Recommend for Transfer')).toBeVisible();
  await sup.getByRole('tab', { name: 'History', exact: true }).click();
  if (WITH_FIXES)
    await expect(
      sup.getByRole('table', { name: 'Decision history' }).getByText('Recommend for Transfer'),
    ).toBeVisible();
  await evidence(sup, '20-case-completed-history');
});
