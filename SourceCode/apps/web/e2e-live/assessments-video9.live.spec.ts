import { expect, type Page, test } from '@playwright/test';
import { answer, cpsCaseFor, downloadPdf, returnOne } from './assessment-steps';
import {
  acceptedUnsafeSafety,
  assignFromInbox,
  connectNewServiceCase,
  requestCaseConnect,
} from './case-connect-steps';
import {
  approveOne,
  caseTab,
  closeOpened,
  localInput,
  PASSWORD,
  randomFamily,
  shot,
  signIn,
} from './live-session';
import { completeUnsafeSafetyAssessment } from './safety-unsafe';

/**
 * Video 9 (Assessments, parts 1–3) live walk on localhost: the assessment lifecycle on a CPS case
 * and on a service case (spec rows A-1…A-21; docs/briefs/demo-validation-video9-assessments.md).
 *
 * CPS case: the catalogue (A-2, A-3 gating by program assignment, A-4 completed on save), the
 * trafficking indicators screen (B-14) saved as a step draft and resumed (A-9), submitted, Returned
 * from the approval queue with a comment, changed in place and sent again (A-7, A-14), then
 * Accepted on the record the queue opens (A-12, A-13, A-10); the exit survey Completed on save with
 * no approval (B-15). Service case (Case Connect): its own catalogue (A-2, A-3); the family risk
 * reassessment (B-10) planned Close raises the in-home safety assessment follow-up on approval
 * (A-19); its record's History (versions) and server PDF (A-5); Copy to a pre-filled draft and
 * Delete draft (A-8); the safety assessment Unsafe is flagged for a 24-hour decision in the queue
 * (A-12, rule work.approval-24h) and its approval closes the follow-up. Test 6 asserts this branch's
 * rule fixes (B-6, B-8) and passes once the branch is stacked. Synthetic users and data only.
 */
const family = randomFamily();
const youth = `Hazel ${family}`;
const younger = `Juniper ${family}`;
const QYIT = 'Quick Youth Indicators for Trafficking \\(QYIT\\)';
const QYIT_TEXT = 'Quick Youth Indicators for Trafficking (QYIT)';
const REASSESSMENT = 'Family Risk Reassessment';
let investigationUrl = '';
let investigationNumber = '';
let caseUrl = '';
let caseNumber = '';

test.afterEach(closeOpened);
test.describe.configure({ mode: 'serial', timeout: 300_000 });
test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

/** The open form's region (CPS: "New assessment" or "Change assessment"). */
const cpsForm = (page: Page) => page.getByRole('region', { name: /^(New|Change) assessment$/ });
const stepButton = (page: Page, label: string) =>
  page
    .getByRole('navigation', { name: 'Form steps' })
    .getByRole('button', { name: new RegExp(`^(\\d+ )?${label}( \\(complete\\))?$`) });

/**
 * The CPS case's Assessments tab, once its starting safety assessment has loaded (before the fix
 * 945e681d a pick made earlier could be replaced by that late form).
 */
async function cpsAssessments(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await expect(page.getByLabel('Safety decision (required)')).toBeVisible();
}

/** The service case's catalogue once its titles have loaded (before a screenshot). */
async function labelled(page: Page): Promise<void> {
  await expect(
    page
      .getByRole('table', { name: 'Assessment Template' })
      .getByRole('cell', { name: 'Caregiver Substance Use Screening', exact: true }),
  ).toBeVisible();
}

/** A-12: the "Assessments pending approval" tab row of an item (by its case number). */
async function pendingAssessmentRow(page: Page, search: string, title: string) {
  await page.goto('/app/work/approvals');
  const tab = page.getByRole('tab', { name: /^Assessments pending approval/ });
  // The queue loads before the tab switch takes effect; search once the tab is the selected one.
  await expect(page.getByRole('button', { name: /^Approve / }).first()).toBeVisible();
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  const box = page.getByRole('searchbox', { name: 'Search Approvals' });
  await box.fill(search);
  await expect(box).toHaveValue(search);
  return page.getByRole('row').filter({ hasText: search }).filter({ hasText: title });
}

test('video 9 · 1: CPS case catalogue; the trafficking screen returned, changed and accepted', async ({
  browser,
}) => {
  const c = await cpsCaseFor(browser, family, [
    ['Hazel', '2011-02-02', 'Alleged victim'],
    ['Juniper', '2019-04-04', 'Alleged victim'],
    ['Rowan', '1988-08-08', 'Alleged maltreator'],
  ]);
  investigationUrl = c.investigationUrl;
  investigationNumber = c.investigationNumber;
  const worker = await signIn(browser, 'syn.caseworker');
  await worker.goto(investigationUrl);
  await cpsAssessments(worker);

  // A-2, A-3, A-4, A-17: the catalogue lists every type with its action; out-of-home types say why
  // they cannot start; the exit survey is completed on save; no legacy type without instances.
  const catalogue = worker.getByRole('table', { name: 'Assessment Template' });
  await expect(catalogue.getByRole('button', { name: `Start ${QYIT_TEXT}` })).toBeVisible();
  await expect(
    catalogue.getByRole('row').filter({ hasText: 'CANS-Out of Home Placement Service' }),
  ).toContainText('Needs a program assignment: Out of Home');
  await expect(
    catalogue.getByRole('row').filter({ hasText: 'Transition to Adulthood Exit Survey' }),
  ).toContainText('completed on save');
  await expect(catalogue.getByText('Risk Assessment Legacy')).toHaveCount(0);
  await shot(worker, 'video9-01-cps-catalogue');

  // B-14: the youth (age and person ID filled from the person), the four items, the sign-off.
  await catalogue.getByRole('button', { name: `Start ${QYIT_TEXT}` }).click();
  const form = cpsForm(worker);
  await expect(form.getByLabel('Route to supervisor')).toHaveValue('');
  await form.getByRole('button', { name: 'Add the youth' }).click();
  await form.getByLabel('Child Name (required)').selectOption({ label: youth });
  await expect(form.getByLabel('Age', { exact: true })).not.toHaveValue('');
  // A-9: a draft per step. The youth step is saved as a draft; the instance is a Draft the worker
  // resumes with Edit (its youth kept), then goes on to the indicators.
  await form.getByRole('button', { name: 'Save as draft' }).click();
  await expect(worker.getByText('Form Saved Successfully')).toBeVisible();
  const draft = worker.getByRole('row').filter({ hasText: QYIT_TEXT }).first();
  await expect(draft).toContainText('Draft');
  await draft.getByRole('button', { name: `Edit ${QYIT_TEXT}` }).click();
  await expect(cpsForm(worker).getByLabel('Child Name (required)')).toHaveValue(/./);
  await stepButton(worker, 'Indicators').click();
  for (let n = 1; n <= 4; n++) await answer(form, new RegExp(`^${n}\\. `), n === 2 ? 'Yes' : 'No');
  await form.getByRole('button', { name: 'Next' }).click();
  // A yes on any item makes "referral required" Yes by default.
  await expect(
    form
      .getByRole('group', { name: /^As a result of the screening/ })
      .getByRole('radio', { name: 'Yes', exact: true }),
  ).toBeChecked();
  await form.getByLabel('Referral', { exact: true }).selectOption({ index: 1 });
  await form.getByRole('button', { name: 'Next' }).click();
  // A-11: the missing-required check names the completion date.
  await form.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(worker.getByText('Please select Assessment completion date').first()).toBeVisible();
  await form.getByLabel('Assessment completion date (required)').fill(localInput(0));
  await form.getByLabel('Case Worker Comments').fill('SYN: screened with the youth at school.');
  await form.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(worker.getByText('Assessment submitted to your supervisor.')).toBeVisible();

  // A-12: the queue's assessments tab (24-hour flag No for a screening), then Return with a comment.
  const sup = await signIn(browser, 'syn.supervisor');
  const row = await pendingAssessmentRow(sup, investigationNumber, QYIT_TEXT);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('No');
  await shot(sup, 'video9-02-queue-assessments-tab');
  await returnOne(sup, QYIT, investigationNumber, 'SYN: add the date the youth was seen.');

  // A-7, A-14: Rejected; the same instance is changed and sent back to Review.
  await worker.goto(investigationUrl);
  await cpsAssessments(worker);
  const instance = worker.getByRole('row').filter({ hasText: QYIT_TEXT }).first();
  await expect(instance).toContainText('Rejected');
  await instance.getByRole('button', { name: /^(Edit|Change and send again) / }).click();
  await stepButton(worker, 'Sign-off').click();
  await cpsForm(worker).getByLabel('Case Worker Comments').fill('SYN: seen at school on the day screened.');
  await cpsForm(worker).getByRole('button', { name: 'Submit for approval' }).click();
  await expect(worker.getByText('Assessment submitted to your supervisor.')).toBeVisible();
  await expect(instance).toContainText('Review');

  // A-13, A-10: the queue's case number opens the instance itself; the supervisor accepts it there.
  const again = await pendingAssessmentRow(sup, investigationNumber, QYIT_TEXT);
  await again.getByRole('link', { name: new RegExp(investigationNumber) }).click();
  await sup.waitForURL(/\?assessment=/);
  const review = sup.getByRole('form', { name: 'Supervisor review' });
  await review.getByRole('button', { name: 'Submission' }).click();
  await expect(review.getByText('Please select Assessment Status')).toBeVisible();
  await review.getByRole('radio', { name: 'Accepted' }).check();
  await review.getByLabel('Supervisor Comments').fill('SYN: referral to the regional navigator agreed.');
  await review.getByRole('button', { name: 'Submission' }).click();
  // A-21: the status shows at once, without a reload.
  await expect(sup.getByRole('row').filter({ hasText: QYIT_TEXT }).first()).toContainText('Approved');
  await shot(sup, 'video9-03-qyit-approved');
});

test('video 9 · 2: CPS case exit survey completed on save; the safety assessment Unsafe and accepted', async ({
  browser,
}) => {
  const worker = await signIn(browser, 'syn.caseworker');
  await worker.goto(investigationUrl);
  await cpsAssessments(worker);
  // B-15, A-4: no route select, "Save and complete", status Completed, nothing in the queue.
  await worker
    .getByRole('table', { name: 'Assessment Template' })
    .getByRole('button', { name: 'Start Transition to Adulthood Exit Survey' })
    .click();
  const form = cpsForm(worker);
  await expect(form.getByLabel('Route to supervisor')).toHaveCount(0);
  await form.getByLabel('Select your Jurisdiction').selectOption({ label: 'Demo County' });
  await form.getByRole('button', { name: 'Next' }).click();
  await form.getByRole('button', { name: 'Add the youth' }).click();
  await form
    .getByRole('combobox', { name: /\(required\)$/ })
    .first()
    .selectOption({ label: youth });
  for (const box of await form.getByRole('textbox', { name: /Initial.*\(required\)/ }).all())
    await box.fill('S');
  await form.getByRole('button', { name: 'Next' }).click();
  // Only "Yes" shows the questions; a youth on runaway is not eligible.
  await answer(form, /^Is the Youth eligible to participate/, 'No: On Runaway');
  await expect(form.getByText(/^1\. I have a place to live/)).toHaveCount(0);
  await form.getByRole('button', { name: 'Save and complete' }).click();
  const survey = worker.getByRole('row').filter({ hasText: 'Transition to Adulthood Exit Survey' }).first();
  await expect(survey).toContainText('Completed');
  await shot(worker, 'video9-04-exit-survey-completed');
  const sup = await signIn(browser, 'syn.supervisor');
  await expect(await pendingAssessmentRow(sup, investigationNumber, 'Exit Survey')).toHaveCount(0);

  // Case Connect needs an accepted Unsafe safety assessment of each child (OOH Q-1).
  await acceptedUnsafeSafety(worker, sup, investigationUrl, investigationNumber, [youth, younger]);
});

test('video 9 · 3: Case Connect opens the in-home service case', async ({ browser }) => {
  const worker = await signIn(browser, 'syn.caseworker');
  await requestCaseConnect(worker, investigationUrl);
  const sup = await signIn(browser, 'syn.supervisor');
  const connected = await connectNewServiceCase(sup, investigationNumber);
  caseNumber = connected.caseNumber;
  await connected.dialog.getByRole('button', { name: 'Yes, go and assign' }).click();
  await sup.waitForURL(/\/app\/home\?inbox=service/);
  await assignFromInbox(sup, caseNumber);
  await sup.goto(investigationUrl);
  await sup.getByRole('link', { name: `Service case ${caseNumber}` }).click();
  await sup.waitForURL(/casework\/cases\//);
  caseUrl = sup.url();
});

test('video 9 · 4: the risk reassessment planned Close raises the safety follow-up; the PDF downloads', async ({
  browser,
}) => {
  const worker = await signIn(browser, 'syn.caseworker');
  await caseTab(worker, caseUrl, 'Assessments');
  await worker.getByLabel('Assessment to complete').selectOption({ label: REASSESSMENT });
  // B-10: household, the risk index at its lowest answers, no override; Low → Close recommended.
  await worker.getByRole('button', { name: 'Add Household' }).click();
  await worker.getByLabel('Name, row 1').selectOption({ label: younger });
  const lowest: [RegExp, string][] = [
    [/^RR1\. /, 'None'],
    [/^RR3\. /, 'No'],
    [/^RR6\. /, 'No history of alcohol or substance abuse problem'],
    [/^RR7\. /, 'No problems with adult relationships'],
    [/^RR8\. /, 'No history of mental health problem'],
  ];
  for (const [group, option] of lowest) await answer(worker, group, option);
  for (const group of [/^RR2\. /, /^RR5\. /, /^RR9\. /, /^RR10\. Case plan progress: Primary/]) {
    await worker.getByRole('group', { name: group }).getByRole('radio').first().check();
  }
  await worker
    .getByRole('group', { name: /^RR4\. / })
    .getByLabel('None of the above')
    .check();
  await answer(worker, /^RR10\. Case plan progress: Secondary/, 'No secondary caregiver');
  for (let n = 1; n <= 5; n++) await answer(worker, new RegExp(`^${n}\\. .*\\(required\\)$`), 'No');
  await expect(
    worker.getByRole('group', { name: 'RECOMMENDED DECISION' }).getByRole('radio', { name: 'Close' }),
  ).toBeChecked();
  await answer(worker, /^PLANNED ACTION/, 'Close');
  await expect(worker.getByText('A closing safety assessment is required.')).toBeVisible();
  await expect(
    worker
      .getByRole('group', { name: 'Follow-up' })
      .getByRole('radio', { name: 'In-home safety assessment required' }),
  ).toBeChecked();
  await worker.getByRole('button', { name: 'Send to the supervisor' }).click();
  await expect(worker.getByText(/^Assessment sent to the supervisor/)).toBeVisible();

  const sup = await signIn(browser, 'syn.supervisor');
  await approveOne(sup, REASSESSMENT, caseNumber);

  // A-19: the follow-up is a due item on the case ("What is due") for the family worker.
  await caseTab(worker, caseUrl, 'Assessments');
  const due = worker.getByRole('region', { name: 'What is due' });
  await expect(due.getByText(/In-home safety assessment/).first()).toBeVisible();
  await labelled(worker);
  await shot(worker, 'video9-05-follow-up-due');

  // A-2, A-3: the service case's own catalogue — the placement and transition types it offers, the
  // out-of-home-only Life Skills Assessment gated by program assignment.
  const catalogue = worker.getByRole('table', { name: 'Assessment Template' });
  await expect(
    catalogue.getByRole('button', { name: 'Start Facilitated Meeting Referral Form' }),
  ).toBeVisible();
  await expect(
    catalogue.getByRole('button', { name: 'Start Placement Request Form - Attachment A' }),
  ).toBeVisible();
  await expect(catalogue.getByRole('row').filter({ hasText: 'Life Skills Assessment' })).toContainText(
    'Needs a program assignment: Out of Home',
  );

  // A-5 (increment 223): the approved reassessment downloads as a PDF; its record shows the
  // versions it went through (A-7: Review, then Approved) in the History table.
  const approved = worker.getByRole('row').filter({ hasText: REASSESSMENT }).first();
  await approved.getByRole('button', { name: `View ${REASSESSMENT}` }).click();
  // (The status words of the History, fixed on this branch, are asserted in test 6.)
  const history = worker.getByRole('table', { name: 'History' });
  await expect(history).toContainText(/approved/i);
  expect(await history.getByRole('row').count()).toBeGreaterThanOrEqual(3);
  const file = await downloadPdf(worker, REASSESSMENT);
  expect(file).toContain(caseNumber);

  // A-8: Copy makes a new pre-filled draft (after the reference's "Confirm Revision"); the draft
  // keeps the copied answers, and only a draft can be deleted.
  worker.once('dialog', (d) => d.accept());
  await approved.getByRole('button', { name: `Copy ${REASSESSMENT} to a new draft` }).click();
  // (By the status cell: hasText is case-insensitive and "to a new draft" is in every row's actions.)
  const copied = worker
    .getByRole('row')
    .filter({ hasText: REASSESSMENT })
    .filter({ has: worker.getByRole('cell', { name: 'Draft', exact: true }) });
  await expect(copied).toHaveCount(1);
  await copied.getByRole('button', { name: `Continue ${REASSESSMENT}` }).click();
  await expect(
    worker.getByRole('group', { name: /^RR3\. / }).getByRole('radio', { name: 'No', exact: true }),
  ).toBeChecked();
  await worker.getByRole('button', { name: 'Stop changing' }).click();
  worker.once('dialog', (d) => d.accept());
  await copied.getByRole('button', { name: `Delete ${REASSESSMENT} draft` }).click();
  await expect(copied).toHaveCount(0);
  await expect(approved).toContainText('Approved');
});

test('video 9 · 5: the Unsafe safety assessment is a 24-hour decision; its approval closes the follow-up', async ({
  browser,
}) => {
  const worker = await signIn(browser, 'syn.caseworker');
  await worker.goto(caseUrl);
  await completeUnsafeSafetyAssessment(worker, younger);
  const sup = await signIn(browser, 'syn.supervisor');
  const row = await pendingAssessmentRow(sup, caseNumber, 'Safety Assessment');
  await expect(row).toContainText(/Yes, .*Unsafe safety decision/);
  await shot(sup, 'video9-06-24-hour-flag');
  await approveOne(sup, 'Safety Assessment', caseNumber);
  await caseTab(worker, caseUrl, 'Assessments');
  await expect(
    worker.getByRole('region', { name: 'What is due' }).getByText(/In-home safety assessment/),
  ).toHaveCount(0);
  await labelled(worker);
  await shot(worker, 'video9-07-follow-up-done');
});

/**
 * The rule fixes of this branch (they pass once the branch is stacked and the live stack serves it;
 * on 8119305c the meeting referral accepts no type and the declined screen asks for its items):
 * B-6 "Type of Facilitated Meeting*" needs at least one type, and a Family Team Decision Meeting its
 * key decision point (form assessment.meeting-referral v2); B-8 a lethality screen the victim
 * declined is sent without item answers (dv.lethality-screen v2); A-7 the record's History lists the
 * status words (Review, Approved), not the codes.
 */
test('video 9 · 6: the meeting referral needs a meeting type; a declined lethality screen is sent', async ({
  browser,
}) => {
  const worker = await signIn(browser, 'syn.caseworker');
  await caseTab(worker, caseUrl, 'Assessments');
  const approved = worker.getByRole('row').filter({ hasText: REASSESSMENT }).first();
  await approved.getByRole('button', { name: `View ${REASSESSMENT}` }).click();
  const history = worker.getByRole('table', { name: 'History' });
  await expect(history).toContainText('Approved');
  await expect(history).toContainText('Review');
  await expect(history).not.toContainText('submitted');
  await approved.getByRole('button', { name: `Hide ${REASSESSMENT}` }).click();

  await worker
    .getByLabel('Assessment to complete')
    .selectOption({ label: 'Facilitated Meeting Referral Form' });
  await stepButton(worker, 'Family Access / Meeting Needs').click();
  await worker.getByRole('button', { name: 'Send to the supervisor' }).click();
  const noType = worker.getByText('Please select at least one Type of Facilitated Meeting');
  await expect(noType.first()).toBeVisible();
  await worker.getByLabel('Family Team Decision Meeting - Please select key decision point').check();
  // The form's messages are worked out again on the next Send.
  await worker.getByRole('button', { name: 'Send to the supervisor' }).click();
  await expect(noType).toHaveCount(0);
  await expect(
    worker.getByText('Please select the key decision point of the Family Team Decision Meeting').first(),
  ).toBeVisible();
  await worker.getByLabel('Placement Change/Stability').check();
  // Placement Change/Stability prompts the placement request (B-6, A-19).
  await expect(worker.getByText('The Worker must complete Placement Request if Applicable.')).toBeVisible();

  // B-8: the victim declined; relationship and consent stay required, the 11 items do not. (A new
  // form is left by picking the next type.)
  await worker
    .getByLabel('Assessment to complete')
    .selectOption({ label: 'LAP (Lethality Assessment Program)' });
  await worker.getByRole('button', { name: "Add client's name" }).click();
  await worker.getByLabel("Client's name, row 1").selectOption({ label: `Rowan ${family}` });
  await worker.getByLabel('Relationship to offender (required)').selectOption({ index: 1 });
  await answer(worker, /^Consent to follow-up call from service provider/, 'No');
  await worker.getByLabel('Check here if victim declined to be screened').check();
  await stepButton(worker, 'Sign-off').click();
  const pad = worker.getByRole('img', { name: 'Signature Person completing the report drawing area' });
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  if (box) {
    await worker.mouse.move(box.x + 20, box.y + 40);
    await worker.mouse.down();
    await worker.mouse.move(box.x + 120, box.y + 60);
    await worker.mouse.up();
  }
  await worker.getByRole('button', { name: 'Send to the supervisor' }).click();
  await expect(worker.getByText(/^Assessment sent to the supervisor/)).toBeVisible();
  const screen = worker.getByRole('row').filter({ hasText: 'LAP (Lethality Assessment Program)' }).first();
  await expect(screen).toContainText('Review');
});
