import { expect, type Page, test } from '@playwright/test';
import { completeNewPerson } from './add-person';
import {
  acceptedUnsafeSafety,
  assignFromInbox,
  connectNewServiceCase,
  requestCaseConnect,
} from './case-connect-steps';
import {
  approveOne,
  closeOpened,
  localInput,
  PASSWORD,
  randomFamily,
  removalApprover,
  removalTab,
  reviewPlacement,
  shot,
  signIn,
} from './live-session';
import {
  addParentProgram,
  approveRemovalsOnCase,
  custodyFrom,
  recordCitizenship,
  recordCourtBeforeRemoval,
  recordRemoval,
} from './ooh-steps';
import {
  casePlan,
  permanencyPlan,
  sendHospitalization,
  servicePlan,
  socialHistory,
  vendorServiceLog,
  visitationPlan,
  youthTransitionPlan,
} from './ooh-services';
import {
  approveLivingArrangements,
  endShelterCustodyAndCommit,
  expectCaseConnectRequestDialog,
  expectCourtFormRows,
  expectCourtRecords,
  expectNewServiceCase,
  expectOohRail,
  expectParentActive,
  expectProgramsAfterRemoval,
  openCpsCaseFromDashboard,
  recordHealthPassport,
  sendLivingArrangement,
  shownDay,
} from './ooh-entry';
import {
  expectApprovedPlacementActions,
  expectSecondPlacementRefused,
  placeWithChecks,
  resendReturnedPlacement,
  returnOnePlacement,
} from './ooh-placement-checks';
import { expectRemovalFormRows } from './ooh-removal-checks';
import { assignInDialog, chooseSupervisor } from './pick';
import { approvePurchaseInFinance, approvePurchaseInQueue, requestPurchase } from './purchase-steps';
import { registerVendor } from './removal-finance';
import { newRemovalWalk } from './removal-walk';
import { completeSdm } from './sdm';

/**
 * Increment 232: the out-of-home live walk, Flow 1 of the "Out of Home Services" videos (spec part A,
 * OOH-1 to OOH-49), through the real UI on localhost. A CPS IR report on two siblings (6 and 15) is
 * screened in; the safety assessment is Unsafe and accepted; Case Connect opens the service case and
 * the supervisor assigns it from the assign inbox; Court (Shelter petition, hearing, legal custody
 * "Shelter care order to agency"); citizenship; the B4 removal of both siblings through the checklist,
 * approved by the supervisor; the Out of Home program and the parent's Auxiliary services program;
 * Search Provider, Add Provider and the Placement review; a hospital living arrangement with an
 * overlap refused, approved, and the child's Health › Hospitalization; the right rail's checklists;
 * then the permanency plan, social history, visitation plan, service log, a purchase under $1,000,
 * the case plan, the youth transition plan and the service plan. Flow 2 is out-of-home-rfs.live.spec.ts.
 * Synthetic users, providers (SYN Aspen Family Home, tools/seed-dev.mjs) and data only.
 */
const family = randomFamily();
const younger = `Juniper ${family}`;
const youth = `Hazel ${family}`;
const parent = `Rowan ${family}`;
const children = [younger, youth];
/** The demo provider (tools/seed-dev.mjs); LIVE_OOH_PROVIDER=<name>|<id> spares its beds while developing. */
const [PROVIDER = 'SYN Aspen Family Home', PROVIDER_ID = 'SYN-PRV-020'] =
  process.env['LIVE_OOH_PROVIDER']?.split('|') ?? [];
const NARRATIVE = 'SYN narrative: the children were left without food or supervision for two days.';
let reportUrl = '';
let investigationUrl = '';
let investigationNumber = '';
let caseUrl = '';
let caseNumber = '';

test.afterEach(closeOpened);
// The demo validation checks make each step longer than the config's two minutes on the shared stack.
test.describe.configure({ mode: 'serial', timeout: 300_000 });
test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

/** The right rail's checklist item reads its state in words ("Done", "To do", …). */
const railItem = (page: Page, card: string, item: string) =>
  page.getByRole('region', { name: card }).getByRole('listitem').filter({ hasText: item }).first();

test('flow 1 · 1: a CPS IR report on two siblings; the safety assessment is Unsafe and accepted', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.intake');
  await page.getByRole('link', { name: 'New report' }).first().click();
  await page.getByLabel('Phone').check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  reportUrl = page.url().split('?')[0] ?? '';
  await page.getByLabel('Role (required)').selectOption('education');
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('School nurse');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  for (const [given, dob, role] of [
    ['Juniper', '2020-04-04', 'Alleged victim'],
    ['Hazel', '2011-02-02', 'Alleged victim'],
    ['Rowan', '1988-08-08', 'Alleged maltreator'],
  ] as const) {
    await page.getByLabel('Given name').fill(given);
    await page.getByLabel('Family name (required)').fill(family);
    await page.getByLabel('Date of birth').fill(dob);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'Create new person' }).click();
    // OOH-10: the parent is the head of household the service case banner shows.
    if (role === 'Alleged maltreator') await page.getByLabel('Head of household', { exact: true }).check();
    await completeNewPerson(page, role, dob);
    await expect(page.getByRole('button', { name: `Remove ${given} ${family}` })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/^Date of the alleged incident/).fill('2026-11-01');
  await page.getByLabel(/^Where it happened/).fill('SYN family home');
  await page.getByLabel('What the reporter described (required)').fill(NARRATIVE);
  await page
    .getByRole('textbox', { name: /^History Clearance Information/ })
    .fill('SYN: no prior CPS history.');
  await page.getByRole('button', { name: 'Save narrative' }).click();
  for (const victim of children) {
    await page.getByLabel('Maltreatment type').selectOption('neglect');
    await page.getByLabel('Alleged victim').selectOption({ label: victim });
    await page.getByLabel('Alleged maltreator').selectOption({ label: parent });
    await page.getByRole('button', { name: 'Add allegation' }).click();
    await expect(page.getByText('Allegation added.')).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#step-heading')).toContainText('Screening');
  await completeSdm(page, 'Inadequate supervision');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Submit for screening' }).click();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor')).toBeVisible();

  const sup = await signIn(browser, 'syn.supervisor');
  await sup.goto(reportUrl);
  await sup.getByLabel('Pathway').selectOption('ir');
  await sup.getByLabel('Note to the record').fill('SYN: neglect of two children; investigation.');
  await sup.getByRole('button', { name: 'Record decision' }).click();
  await assignInDialog(sup);
  await sup.getByRole('button', { name: 'Open the case' }).click();
  await sup.waitForURL(/investigation\/cases\//);
  investigationUrl = sup.url();
  investigationNumber =
    /CPS-\d{2}-\d{5}/.exec(
      (await sup
        .getByText(/^Case CPS-/)
        .first()
        .textContent()) ?? '',
    )?.[0] ?? '';

  // OOH-6: the in-home safety assessment of each child is Unsafe; the supervisor accepts it.
  const worker = await signIn(browser, 'syn.caseworker');
  await worker.goto(investigationUrl);
  await worker.getByRole('button', { name: 'Accept the case' }).click();
  await expect(worker.getByText(/^Case accepted\./)).toBeVisible();
  await acceptedUnsafeSafety(worker, sup, investigationUrl, investigationNumber, children);
  // OOH-5: from "My IR Cases" on the dashboard; the Summary shows the intake narrative.
  await openCpsCaseFromDashboard(worker, investigationNumber, NARRATIVE);
  await shot(worker, 'ooh-01-cps-unsafe');
});

test('flow 1 · 2: Case Connect; the supervisor creates the service case and assigns it from the inbox', async ({
  browser,
}) => {
  const worker = await signIn(browser, 'syn.caseworker');
  await expectCaseConnectRequestDialog(worker, investigationUrl);
  await requestCaseConnect(worker, investigationUrl);
  await shot(worker, 'ooh-02-case-connect-requested');
  const sup = await signIn(browser, 'syn.supervisor');
  const connected = await connectNewServiceCase(sup, investigationNumber);
  caseNumber = connected.caseNumber;
  // B1: the confirmation asks to go to the Assign Service Case Inbox (the wording before the demo
  // validation fix is accepted so the walk also runs against the stack that still serves it).
  await expect(
    connected.dialog.getByText(
      /Would you like to navigate to Assign Service Case Inbox\?|Do you want to assign the case to a caseworker now\?/,
    ),
  ).toBeVisible();
  await shot(sup, 'ooh-03-service-case-created');
  // Increment 246: Yes, go and assign opens the ASSIGN SERVICE CASE inbox, To be assigned.
  await connected.dialog.getByRole('button', { name: 'Yes, go and assign' }).click();
  await sup.waitForURL(/\/app\/home\?inbox=service/);
  await assignFromInbox(sup, caseNumber);
  await shot(sup, 'ooh-04-assigned-from-inbox');
  await sup.goto(investigationUrl);
  await sup.getByRole('link', { name: `Service case ${caseNumber}` }).click();
  await sup.waitForURL(/casework\/cases\//);
  caseUrl = sup.url();
  // OOH-9, OOH-10: the worker sees the case under their name; the banner shows the number, the head
  // of household and the worker; everyone is Inactive until a program assignment exists.
  await expectNewServiceCase(worker, caseUrl, caseNumber, parent, 'SYN Case Worker', 3);
});

test('flow 1 · 3–4: Court (Shelter petition, hearing, shelter care custody) and citizenship', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await expectCourtFormRows(page, caseUrl, children);
  await recordCourtBeforeRemoval(page, caseUrl, {
    children,
    hearingHoursAgo: 1,
    nextHearingInDays: 25,
    custodyFrom: custodyFrom(),
  });
  // B2 grids; OOH-13: the adjudicatory hearing the update created.
  await expectCourtRecords(page, caseUrl, younger);
  await shot(page, 'ooh-05-court');
  for (const child of children) await recordCitizenship(page, caseUrl, child);
});

test('flow 1 · 5: both siblings removed through the checklist; the supervisor approves', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await removalTab(page, caseUrl, 'Child Removal');
  // Increment 228: the child cards show the Unsafe recommendation from the CPS case.
  await expect(page.getByText('Safety assessment recommendation: Unsafe').first()).toBeVisible();
  await shot(page, 'ooh-06-child-cards');
  // B4: the form's labels, lists, defaults and conditional questions; SEND with nothing filled.
  await expectRemovalFormRows(page, caseUrl, younger);
  await recordRemoval(page, caseUrl, {
    children,
    caregiver: parent,
    removedAt: localInput(6),
    entry: 'foster-home',
    circumstances: ['Neglect', "Caretaker's Drug Use"],
    efforts: ['Due to the Emergent Nature of the Situation, Reasonable Efforts could not be made'],
    reasonNotMade: 'imminent-danger',
    saveDisabilities: true,
    shot: 'ooh-07-removal-checklist',
  });
  const sup = await signIn(browser, removalApprover());
  await approveRemovalsOnCase(sup, caseUrl, 2);
  await shot(sup, 'ooh-08-removals-approved');
});

test('flow 1 · 6: the Out of Home program appears; the parent gets Auxiliary services', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  // OOH-25, B5: the Out of Home assignment is system-made from the removal date; the children are
  // Active in household; the alert, the add form and "Please select Start Date.".
  await expectProgramsAfterRemoval(page, caseUrl, children, parent, shownDay(6));
  await addParentProgram(page, caseUrl, parent);
  await expectParentActive(page, caseUrl, parent, 3);
  await shot(page, 'ooh-09-programs');
});

test('flow 1 · 7: Search Provider, Add Provider; the supervisor approves in Placement review', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  const placement = {
    children,
    provider: PROVIDER,
    providerId: PROVIDER_ID,
    structure: 'regular-foster-care',
    startAt: localInput(5),
    beforeRemovalAt: localInput(8),
    justification: 'SYN: a licensed home in the children’s school area that keeps the siblings together.',
  };
  await placeWithChecks(page, caseUrl, { ...placement, shot: 'ooh-10-placement-added' });
  // OOH-31: Return to worker, then the worker edits and sends again; then both are approved.
  const sup = await signIn(browser, 'syn.supervisor');
  const returned = await returnOnePlacement(sup, caseNumber);
  await resendReturnedPlacement(page, caseUrl, returned);
  await reviewPlacement(sup, 'Placement', caseNumber, 2);
  await expectApprovedPlacementActions(page, caseUrl, younger, PROVIDER);
  await shot(page, 'ooh-11-placements');
  // OOH-26: one placement at a time.
  await expectSecondPlacementRefused(page, caseUrl, {
    ...placement,
    children: [younger],
    startAt: localInput(4),
  });
});

test('flow 1 · 8–9: a hospital stay; an overlapping one is refused; approval fills Health › Hospitalization', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await sendHospitalization(page, caseUrl, younger, {
    type: 'er-medical',
    hospital: 'SYN General Hospital',
    hoursAgo: 2,
    erVisit: true,
    overstay: true,
  });
  await expect(page.getByText(/^Living arrangement sent for approval\./).first()).toBeVisible();
  await expect(page.getByText(/Please check the Hospitalization tab/).first()).toBeVisible();
  // B7: hospital types may not overlap each other for the same child.
  await sendHospitalization(page, caseUrl, younger, {
    type: 'inpatient-medical',
    hospital: 'SYN County Medical Centre',
    hoursAgo: 1,
    erVisit: false,
    overstay: false,
  });
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'This hospitalization overlaps another hospitalization of the child.' }),
  ).toBeVisible();
  await shot(page, 'ooh-12-overlap-refused');
  const sup = await signIn(browser, 'syn.supervisor');
  await approveOne(sup, 'Living arrangement', caseNumber);
  const open = sup.getByRole('link', { name: 'Open the child’s Hospitalization tab' });
  await expect(open).toBeVisible();
  const href = (await open.getAttribute('href')) ?? '';
  await page.goto(href);
  const stays = page.getByRole('table', { name: 'Hospitalizations' });
  await expect(stays.getByRole('row').filter({ hasText: 'SYN General Hospital' })).toContainText('Medical');
  await page.getByRole('button', { name: /^View the hospitalization at SYN General Hospital/ }).click();
  await expect(page.getByText('An approved living arrangement')).toBeVisible();
  await shot(page, 'ooh-13-health-hospitalization');
  // OOH-26, OOH-50: a living arrangement may run beside the placement and the hospital stay (College);
  // only Relative / Fictive Kin against Relative / Fictive Kin is blocked.
  await expect(
    await sendLivingArrangement(page, caseUrl, { child: younger, type: 'college', hoursAgo: 1 }),
  ).toHaveCount(0);
  await expect(page.getByText(/^Living arrangement sent for approval\./).first()).toBeVisible();
  const kin = { child: youth, type: 'relative-fictive-kin', caregiver: parent, relationship: 'grandparent' };
  await expect(await sendLivingArrangement(page, caseUrl, { ...kin, hoursAgo: 3 })).toHaveCount(0);
  await expect(
    (await sendLivingArrangement(page, caseUrl, { ...kin, hoursAgo: 2 })).filter({
      hasText: 'This arrangement overlaps another Relative / Fictive Kin Home arrangement of the child.',
    }),
  ).toBeVisible();
  await approveLivingArrangements(sup, caseNumber, 2);
  // B7: the health passport for the placement.
  await recordHealthPassport(page, caseUrl, younger, PROVIDER);
});

test('flow 1 · 10: the right rail checklists tick from the records; legal custody moves to commitment', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await expectOohRail(page, caseUrl, younger, PROVIDER, 'Shelter care order to agency');
  // OOH-15: the shelter custody is ended and "Committed to the agency" added; the rail follows.
  await endShelterCustodyAndCommit(page, caseUrl, younger);
  await expectOohRail(page, caseUrl, younger, PROVIDER, 'Committed to the agency');
  await page.goto(caseUrl);
  await expect(page.getByRole('region', { name: 'Out-of-home care' })).toBeVisible();
  for (const item of [
    'Citizenship',
    'Court petition',
    'Hearing details',
    'Legal custody',
    'Child removal',
    'Placement or living arrangement',
  ])
    await expect(railItem(page, 'Out-of-home entry checklist', item)).toContainText('Done');
  await expect(railItem(page, 'First 60 days', 'Permanency plan')).not.toContainText('Done');
  await expect(page.getByRole('region', { name: 'Out-of-home entry checklist' })).toContainText(
    /\d+ of \d+ done/,
  );
  await shot(page, 'ooh-14-rail');
});

test('flow 1 · 11a: the permanency plan, social history and visitation plan', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await permanencyPlan(browser, page, caseUrl, caseNumber, younger);
  await socialHistory(page, caseUrl, younger);
  await visitationPlan(page, caseUrl, younger);
  await page.goto(caseUrl);
  await expect(railItem(page, 'First 60 days', 'Permanency plan')).toContainText('Done');
  await expect(railItem(page, 'First 60 days', 'Visitation plan')).toContainText('Done');
  await shot(page, 'ooh-15-first-60-days');
});

test('flow 1 · 11b: a vendor service and a purchase authorization under $1,000', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await vendorServiceLog(page, caseUrl, younger, PROVIDER);
  // OOH-42: the vendor comes from the vendor register; one is registered and activated for this run.
  await registerVendor(browser, { ...newRemovalWalk(), family });
  const pa = await requestPurchase(page, caseUrl, {
    child: younger,
    vendor: `SYN Tutoring ${family} LLC`,
    service: 'SYN: daycare while the foster parent works',
    dollars: 450,
    fiscalCategory: 'child-care',
  });
  // OOH-43: under $1,000, case supervisor → funding approval → payment approval.
  await approvePurchaseInQueue(browser, caseNumber, false);
  const payment = await approvePurchaseInFinance(browser, pa);
  await shot(payment, 'ooh-16-purchase-approved');
});

test('flow 1 · 11c: the 0–60 day case plan and the youth transition plan', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await casePlan(browser, page, caseUrl, caseNumber, younger);
  await youthTransitionPlan(page, caseUrl, youth, younger);
  await shot(page, 'ooh-17-ytp');
});

test('flow 1 · 11d: the service plan with goal, objective and action statuses', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await servicePlan(browser, page, caseUrl, caseNumber, family, children, parent);
  await page.goto(caseUrl);
  await expect(railItem(page, 'First 60 days', 'Service plan')).toContainText('Done');
  await shot(page, 'ooh-18-service-plan');
});
