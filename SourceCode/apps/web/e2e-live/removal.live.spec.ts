import { expect, test } from '@playwright/test';
import { completeNewPerson } from './add-person';
import { acceptedUnsafeSafety, connectNewServiceCase, requestCaseConnect } from './case-connect-steps';
import {
  approveOne,
  caseTab,
  closeOpened,
  localInput,
  PASSWORD,
  removalApprover,
  removalTab,
  reviewPlacement,
  shot,
  signIn,
} from './live-session';
import {
  addPlacement,
  custodyFrom,
  recordCitizenship,
  recordCourtBeforeRemoval,
  recordRemoval,
} from './ooh-steps';
import { permanencyPlan } from './ooh-services';
import { assignInDialog, chooseSupervisor, pickWorker } from './pick';
import { approvePurchaseInFinance, approvePurchaseInQueue, requestPurchase } from './purchase-steps';
import { iveDetermination, paymentRuns, registerVendor } from './removal-finance';
import {
  afcarsFile,
  documentsAndSignatures,
  icwaDetermination,
  monthlyContact,
  personProfile,
  qaCaseReview,
} from './removal-records';
import {
  completePlacementPlan,
  creditChecks,
  icpcIncoming,
  icpcOutgoing,
  providerExpense,
  runawayArrangement,
  startAdoption,
  subsidyPaymentsTab,
} from './removal-services';
import { newRemovalWalk } from './removal-walk';
import { completeSdm } from './sdm';

/**
 * Child removal and foster care placement through the real UI on localhost (increment 8): a CPS
 * report is screened in; the caseworker asks for a service case with Case Connect and the supervisor
 * creates it (225); the supervisor assigns it; the family worker records citizenship and the court
 * (241), then the B4 removal (242) through its checklist pop-up (228); the supervisor approves; the
 * child is placed through Search Provider and Add Provider and the supervisor's Placement review
 * (243), then moved to a relative; the child exits care. Increment 232 brought the walk to the
 * out-of-home screens and split it (removal-services, removal-records, removal-finance). Synthetic
 * users and providers; the password comes from the git-ignored .env.
 */
const w = newRemovalWalk();
const { family } = w;
const child = `Rowan ${family}`;

test.afterEach(closeOpened);
test.describe.configure({ mode: 'serial' });
test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

test('removal 1: a neglect report is recorded and screened in', async ({ browser }) => {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  await page.getByLabel('Phone').check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  w.reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('other');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('Neighbour');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  for (const [given, dob, role] of [
    ['Rowan', '2019-03-03', 'Alleged victim'],
    ['Sasha', '1990-04-04', 'Alleged maltreator'],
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
    .fill('SYN narrative: the child was left alone at home for two days.');
  // Increment 148 (CJAMS): the History Clearance Information is required for CPS.
  await page
    .getByRole('textbox', { name: /^History Clearance Information/ })
    .fill('SYN: no prior CPS history found.');
  await page.getByRole('button', { name: 'Save narrative' }).click();
  await page.getByLabel('Maltreatment type').selectOption('neglect');
  await page.getByLabel('Alleged victim').selectOption({ label: child });
  await page.getByLabel('Alleged maltreator').selectOption({ label: `Sasha ${family}` });
  await page.getByRole('button', { name: 'Add allegation' }).click();
  await expect(page.getByText('Allegation added.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  // Increment 144: no Safety step with the screening tool (its response time decision holds the criteria).
  await expect(page.locator('#step-heading')).toContainText('Screening');
  await completeSdm(page, 'Inadequate supervision');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Submit for screening' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor')).toBeVisible();

  const sup = await signIn(browser, 'syn.supervisor');
  await sup.goto(w.reportUrl);
  await sup.getByRole('button', { name: 'Record decision' }).click();
  await assignInDialog(sup);
  await expect(sup.getByText('Case assigned successfully!')).toBeVisible();
  await sup.getByRole('button', { name: 'Open the case' }).click();
  await sup.waitForURL(/investigation\/cases\//);
  w.investigationUrl = sup.url();
  w.investigationNumber =
    /CPS-\d{2}-\d{5}/.exec(
      (await sup
        .getByText(/^Case CPS-/)
        .first()
        .textContent()) ?? '',
    )?.[0] ?? '';
});

test('removal 2: Case Connect opens the service case; the supervisor assigns it later', async ({
  browser,
}) => {
  const worker = await signIn(browser, 'syn.caseworker');
  await worker.goto(w.investigationUrl);
  await worker.getByRole('button', { name: 'Accept the case' }).click();
  await expect(worker.getByText(/^Case accepted\./)).toBeVisible();
  // OOH Q-1: Case Connect needs the child's Unsafe safety assessment, accepted by the supervisor.
  const sup = await signIn(browser, 'syn.supervisor');
  await acceptedUnsafeSafety(worker, sup, w.investigationUrl, w.investigationNumber, [child]);
  // Increment 225 (OOH-7, OOH-8): the header's Case Connect, then the supervisor's Finish.
  await requestCaseConnect(worker, w.investigationUrl);
  const { dialog, caseNumber } = await connectNewServiceCase(sup, w.investigationNumber);
  w.caseNumber = caseNumber;
  // Assign later keeps the case with the supervisor; the out-of-home walk takes "Yes, go and assign".
  await dialog.getByRole('button', { name: 'Assign later' }).click();
  await sup.goto(w.investigationUrl);
  const link = sup.getByRole('link', { name: `Service case ${caseNumber}` });
  await expect(link).toBeVisible();
  await link.click();
  await sup.waitForURL(/casework\/cases\//);
  w.caseUrl = sup.url();
  await expect(sup.getByText('Child protection case', { exact: true })).toBeVisible();
  await pickWorker(sup.getByLabel(/Family worker/), 'SYN Case Worker');
  await sup.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(sup.getByText('Family worker assigned.')).toBeVisible();
  await shot(sup, 'removal-01-case-assigned');
});

test('court: citizenship, petition, shelter care hearing, order with findings, legal custody', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  // The removal checklist (B4) needs primary citizenship and active legal custody before sending.
  await recordCitizenship(page, w.caseUrl, child);
  await recordCourtBeforeRemoval(page, w.caseUrl, {
    children: [child],
    petitionType: 'cina',
    hearingHoursAgo: 20,
    custodyFrom: custodyFrom(),
  });
  await caseTab(page, w.caseUrl, 'Overview');
  await expect(page.getByText(/Adjudicatory hearing due/).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Court' }).click();
  await page.getByRole('button', { name: /^Record the order/ }).click();
  const order = page.getByRole('group', { name: /Order of the shelter care hearing/ });
  // Increment 177: the CJAMS court order (hearing outcome, court ordered language, details, YES/NO).
  await order.getByLabel('Shelter Care Granted').check();
  await order
    .getByLabel("Continuation of the child in the child's home is contrary to the child's welfare")
    .check();
  await order.getByLabel('Reasonable efforts were not made to prevent removal').check();
  await order.getByLabel(/I confirm the court found/).check();
  await order.getByLabel(/^Court order details/).fill('SYN: shelter care granted; the child stays in care.');
  await order.getByRole('button', { name: 'Save the order' }).click();
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(page.getByText('Court order recorded.')).toBeVisible();
  await shot(page, 'court-01-order');
});

test('removal 3: the family worker records the B4 removal; the checklist passes; it is approved', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await recordRemoval(page, w.caseUrl, {
    children: [child],
    caregiver: `Sasha ${family}`,
    removedAt: localInput(30),
    entry: 'foster-home',
    circumstances: ['Neglect', 'Inadequate Housing'],
    efforts: ['Child Oriented Activity'],
    shot: 'removal-02-checklist',
  });
  // The shelter care hearing on the removal is asked only while no court order covers it.
  const hearing = page.getByRole('group', { name: 'Shelter care hearing' });
  if (await hearing.isVisible()) {
    await hearing.getByLabel(/Hearing date/).fill(localInput(0).slice(0, 10));
    await hearing.getByLabel(/contrary to the child's welfare/).check();
    await hearing.getByLabel('Removal was necessary').check();
    await hearing.getByLabel(/Reasonable efforts/).check();
    await hearing.getByRole('button', { name: 'Save the hearing findings' }).click();
    await expect(page.getByText('Shelter care hearing recorded.')).toBeVisible();
  }
  await shot(page, 'removal-02-submitted');
  // Q8-5: outside Demo County office hours the director approves; 249's toast for a removal.
  const sup = await signIn(browser, removalApprover());
  await approveOne(sup, 'Removal', w.caseNumber);
  await expect(sup.getByText('Child removal approved successfully').first()).toBeVisible();
  // Increment 152 (CJAMS CPS-IR CHILD REMOVAL tab): the CPS case shows the connected case's removal.
  await page.goto(w.investigationUrl);
  await page.getByRole('tab', { name: 'Child removal', exact: true }).click();
  await expect(page.getByRole('link', { name: w.caseNumber, exact: true })).toBeVisible();
  await expect(page.getByText('In care').first()).toBeVisible();
});

test('removal 4: a foster home placement, its exit, and the move to a relative (increments 176, 243)', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await addPlacement(page, w.caseUrl, {
    children: [child],
    provider: 'SYN Foster Home Birch',
    search: { sector: 'private', providerName: 'Birch' },
    structure: 'regular-foster-care',
    relationship: 'non-relative',
    startAt: localInput(29),
    justification: 'SYN: no relative could be reached on the night of removal.',
  });
  const sup = await signIn(browser, 'syn.supervisor');
  await reviewPlacement(sup, 'Placement', w.caseNumber);

  // No overlapping placements (FD 15 ¶196): the foster placement is exited first (B6 End date and time).
  await removalTab(page, w.caseUrl, 'Placement');
  await page.getByRole('button', { name: /^View Placement .* with SYN Foster Home Birch/ }).click();
  await page.getByText('Exit this placement').click();
  const exit = page.getByRole('group', { name: 'Placement exit' });
  const exitAt = localInput(3);
  await exit.getByLabel(/^End date/).fill(exitAt.slice(0, 10));
  await exit.getByLabel(/^End time/).fill(exitAt.slice(11, 16));
  await exit.getByLabel(/^Exit type/).selectOption('change-of-placement');
  await exit.getByLabel(/^Reason for exit/).selectOption('child-needs');
  // Increment 266 (GAP2-31): the least restrictive explanation and the luggage answer are required.
  await exit.getByLabel(/^Explain why this is the least restrictive/).fill('SYN: a closer foster home.');
  await exit
    .getByRole('group', { name: /luggage before their removal was exited/ })
    .getByLabel('Yes')
    .check();
  await exit.getByRole('button', { name: 'Send the exit for approval' }).click();
  await expect(page.getByText('Placement exit recorded successfully and sent for approval.')).toBeVisible();
  await reviewPlacement(sup, 'Placement exit', w.caseNumber);

  // Increment 23: the relative home from the needs match (Choose opens Add Provider).
  await addPlacement(page, w.caseUrl, {
    children: [child],
    provider: 'SYN Kinship Home Willow',
    search: 'match',
    structure: 'relative-foster-care',
    relationship: 'relative',
    startAt: localInput(2),
    justification: 'SYN: the grandmother keeps the child with family.',
  });
  await reviewPlacement(sup, 'Placement', w.caseNumber);
  await removalTab(page, w.caseUrl, 'Placement');
  await expect(page.getByRole('cell', { name: 'SYN Kinship Home Willow' }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: /Child moved to another placement/ })).toBeVisible();
  await shot(page, 'removal-03-placements');
});

test('removal 5: a runaway is reported and ends before exit from care', ({ browser }) =>
  runawayArrangement(browser, w));

test('permanency: the plan is set and approved; the 180-day review starts', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  // Increment 235 (spec part B, B10): Add Permanency Plan with Parent 1, then the ten questions.
  await permanencyPlan(browser, page, w.caseUrl, w.caseNumber, child);
  await page.goto(w.caseUrl);
  await expect(page.getByText(/Permanency plan review/).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Permanency' }).click();
  await expect(page.getByRole('group', { name: 'Review the plan' })).toBeVisible();
  await shot(page, 'permanency-01-approved');
});

test('adoption: with adoption as the concurrent goal, the family is found and selected', ({ browser }) =>
  startAdoption(browser, w));
test('placement plan: written, signed and completed (increment 28)', ({ browser }) =>
  completePlacementPlan(browser, w));
test('subsidy payments: the case lists the Payments tab with the subsidy tabs, no Assistance tab (increment 285)', ({
  browser,
}) => subsidyPaymentsTab(browser, w));
test('provider expenses: a clothing allowance goes through the supervisor, finance review and fiscal supervisor (increment 47)', ({
  browser,
}) => providerExpense(browser, w));
test('ICPC: a request to place the child with a relative in Wisconsin is sent, approved and closed (increment 49)', ({
  browser,
}) => icpcOutgoing(browser, w));
test('ICPC incoming: Wisconsin asks to place a child here; home study, decision, supervision (increment 50)', ({
  browser,
}) => icpcIncoming(browser, w));
test('credit checks: the batch administrator looks for eligible youth; the case shows the tab (increment 51)', ({
  browser,
}) => creditChecks(browser, w));
test('vendors: registered, approved, numbered and the tax id revealed to the fiscal supervisor (increment 71)', ({
  browser,
}) => registerVendor(browser, w));
test('documents and signatures: a placement agreement is uploaded, signed typed and drawn, and executed (increments 68–70)', ({
  browser,
}) => documentsAndSignatures(browser, w));
test('QA case review: the QA lead samples one open case, assigns it, reviews it with the instrument and submits it (increments 52, 163)', ({
  browser,
}) => qaCaseReview(browser, w));

test('purchases: $2,500 goes up the chain and gets an authorization number (increments 45, 238)', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  // Increment 168: the vendor comes from the vendor register (the one activated earlier in the walk).
  w.paNumber = await requestPurchase(page, w.caseUrl, {
    child,
    vendor: `SYN Tutoring ${family} LLC`,
    service: 'SYN: tutoring sessions',
    dollars: 2500,
    fiscalCategory: 'other',
  });
  // OOH-43: $1,000 or more goes case supervisor → agency director → funding → payment approval.
  await approvePurchaseInQueue(browser, w.caseNumber, true);
  await approvePurchaseInFinance(browser, w.paNumber);
  await caseTab(page, w.caseUrl, 'Purchases');
  await expect(page.getByRole('heading', { name: new RegExp(`^${w.paNumber} · `) })).toContainText(
    'Approved',
  );
  await shot(page, 'purchases-01-authorized');
});

test('AFCARS: the data lead generates the period file, reviews it and sends it; the director approves (increment 31)', ({
  browser,
}) => afcarsFile(browser, w));
test('contacts: a face-to-face visit in the residence meets the monthly visit; a correction', ({ browser }) =>
  monthlyContact(browser, w));

test('removal 6: exit from care is approved and the case may then close', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(w.caseUrl);
  await expect(
    page.getByText('No child in out-of-home care (or waiting for removal approval)'),
  ).toBeVisible();
  await removalTab(page, w.caseUrl, 'Child Removal');
  const form = page.getByRole('group', { name: 'Exit from care' });
  await form.getByLabel(/Exit date and time/).fill(localInput(0));
  await form.getByLabel(/^Reason/).selectOption('reunification');
  await form.getByLabel('Note').fill('SYN: home is safe again with a safety plan.');
  await form.getByRole('button', { name: 'Request exit from care' }).click();
  await expect(page.getByText('Exit from care sent to your supervisor.')).toBeVisible();
  const sup = await signIn(browser, 'syn.supervisor');
  await approveOne(sup, 'Exit from care', w.caseNumber);
  await removalTab(page, w.caseUrl, 'Child Removal');
  await expect(page.getByText('Exited care').first()).toBeVisible();
  await removalTab(page, w.caseUrl, 'Placement');
  await expect(page.getByRole('cell', { name: /Child exited care/ })).toBeVisible();
  await shot(page, 'removal-05-exited');
});

test('person profile: the child’s details, address history, identifier and health', ({ browser }) =>
  personProfile(browser, w));
test('IV-E: the IV-E supervisor assigns; the specialist determines and sends; the supervisor approves', ({
  browser,
}) => iveDetermination(browser, w));
test('payments: the worker validates the placement month; finance builds the run; the fiscal supervisor approves', ({
  browser,
}) => paymentRuns(browser, w));
test('ICWA: inquiry gives reason to know; affiliation and determination; the supervisor confirms', ({
  browser,
}) => icwaDetermination(browser, w));
