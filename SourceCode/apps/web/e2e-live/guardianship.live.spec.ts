import { expect, test } from '@playwright/test';
import { addCustody, decideOnStep, endCustody, permanentExit, sendPlacement } from './gap-steps';
import {
  annualReview,
  changeSuspension,
  closingChecklist,
  expectStep,
  guardianshipAgreement,
  guardianshipApplication,
  guardianshipDisclosure,
  guardianshipPlan,
  proceedToPlanning,
  reentryRemoval,
  subsidyRate,
  switchGuardian,
} from './guardianship-steps';
import { concludedHearing, recordOrder } from './gap-steps';
import {
  agencyDay,
  approveOne,
  caseTab,
  closeOpened,
  PASSWORD,
  randomFamily,
  removalApprover,
  reviewPlacement,
  shot,
  signIn,
} from './live-session';
import { approveRemovalsOnCase } from './ooh-steps';
import { type WalkChild, type WalkHome, walkScenario } from './walk-scenario';

/**
 * Increment 286: the guardianship assistance (GAP) live walk, the "Guardianship" training video end to
 * end (gap analysis §2.1, rows GAP1–GAP4), through the real UI on the local stack. The video's
 * preconditions (a child removed and placed with relatives for more than six months) are built by
 * `tools/seed-scenarios-dev.mjs gap-walk` through the API under this run's letters; everything the
 * video shows is then done in the browser, caseworker and supervisor in turn:
 * permanency plan → approval → Proceed → application → approval → agreement → approval → disclosure
 * → approval → court (petition, hearing concluded, custody and guardianship order) → exit (permanent,
 * guardianship) with legal custody → approval → closing checklist (grants the guardianship, Q6) →
 * subsidy rate → approval (activation, program switch) → annual review → approval → re-entry: removal
 * → approval → system suspension → placement refused by the overlap (Q11) → suspension moved →
 * approval → placement → approval → exit home → approval → suspension ended → approval; then the
 * switch of the guardian (279: both guardians have their own provider ID) and its approval.
 * The court order is dated 40 days back so the re-entry and the return can be on real past days.
 * Synthetic data only.
 */
test.describe.configure({ mode: 'serial' });

type Gap = WalkChild & { kin: WalkHome; kinTwo: WalkHome; foster: WalkHome };
const DAYS = { meeting: 50, applicationSigned: 48, orientation: 47, agreementSigned: 45, order: 40 } as const;
const REENTRY = { removal: 20, placement: 19, home: 5 } as const;
const shown = (day: string) =>
  new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));

let w: Gap;
let caseUrl: string;
let base: string;

test.beforeAll(() => {
  test.setTimeout(300_000);
  expect(PASSWORD, 'Set DEV_USER_PASSWORD (from the git-ignored .env)').not.toBe('');
  w = walkScenario<Gap>('gap-walk', randomFamily());
  caseUrl = `/app/casework/cases/${w.caseId}`;
});

test.afterEach(async () => {
  await closeOpened();
});

test('GAP1: permanency plan with a guardianship goal, approval, Proceed into planning', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await guardianshipPlan(page, caseUrl, w.childName, w.parentName);
  const sup = await signIn(browser, 'syn.supervisor');
  await approveOne(
    sup,
    'Permanency plan v1',
    w.caseNumber,
    'Guardianship by a relative (concurrent Guardianship by a non-relative)',
  );
  // Q4: the review is due 180 days after the open removal (already overdue for this child).
  base = await proceedToPlanning(page, caseUrl, w.childName);
  await shot(page, 'gap-01-planning');
});

test('GAP1: application with the guardians from the placement, signatures; supervisor approves', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await guardianshipApplication(page, base, {
    guardians: w.kin.caregivers,
    kinId: w.kin.externalId,
    meetingDaysAgo: DAYS.meeting,
    signedDaysAgo: DAYS.applicationSigned,
    secondary: w.kinTwo,
  });
  const sup = await signIn(browser, 'syn.supervisor');
  await decideOnStep(sup, 'Guardianship application review', w.caseNumber, /^Application approved\.$/);
  await expectStep(sup, 'Application', 'Approved');
  await expectStep(sup, 'Agreement', 'Not started');
});

test('GAP2: agreement to the 18th birthday with the finalization checklist; supervisor approves', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await guardianshipAgreement(page, base, DAYS.agreementSigned);
  const sup = await signIn(browser, 'syn.supervisor');
  await decideOnStep(sup, 'Guardianship agreement review', w.caseNumber, /^Agreement approved\.$/);
  await expectStep(sup, 'Agreement', 'Approved');
  await expectStep(sup, 'Disclosure checklist', 'Not started');
  // The planning rail's agreement panel: approved, starting with the order of custody and guardianship.
  const rail = sup.getByRole('region', { name: 'Guardianship agreement', exact: true });
  await expect(rail).toContainText('Approved');
  await expect(rail).toContainText('When the custody and guardianship order is recorded');
});

test('GAP2: disclosure checklist (items 1-5 from the records); supervisor approves', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await guardianshipDisclosure(page, base, DAYS.orientation);
  // GAP2-6: the closing checklist stays locked until the disclosure checklist is approved.
  await page.goto(`${base}/closing`);
  await expect(page.getByRole('region', { name: '4. Closing checklist' })).toContainText(
    'This step is locked',
  );
  await expect(page.getByRole('button', { name: 'Save the closing checklist' })).toHaveCount(0);
  const sup = await signIn(browser, 'syn.supervisor');
  // GAP2-13, GAP2-14: the inbox opens the step, where the supervisor decides (like the agreement).
  await decideOnStep(
    sup,
    'Guardianship disclosure review',
    w.caseNumber,
    /^Disclosure checklist approved\.$/,
  );
  await page.goto(`${base}/disclosure`);
  await expectStep(page, 'Disclosure checklist', 'Approved');
});

test('GAP3: court order of custody and guardianship, the exit, legal custody; supervisor approves the exit', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await concludedHearing(page, caseUrl, {
    child: w.childName,
    petitionType: 'guardianship',
    hearingType: 'dependency-review',
    daysAgo: DAYS.order,
    notes: 'SYN: custody and guardianship granted.',
    noFurtherInvolvement: true,
  });
  await recordOrder(page, caseUrl, {
    hearingType: 'dependency review',
    outcome: 'Custody and Guardianship',
    daysAgo: DAYS.order,
    plan: 'Guardianship by a relative',
    details: 'SYN: custody and guardianship granted to the relatives.',
  });
  // The exit on the order day; the Court prompt opens Legal Custody for the switch.
  await permanentExit(page, caseUrl, {
    provider: w.kin.name,
    daysAgo: DAYS.order,
    reason: 'custody-guardianship-relative',
  });
  await endCustody(page, w.childName, 'Committed to the agency', DAYS.order);
  await addCustody(
    page,
    w.childName,
    'custody-guardianship-relative',
    'Custody and Guardianship to Relative',
    DAYS.order,
    {
      name: w.kin.caregivers[0],
      relationship: 'Maternal Aunt',
    },
  );
  await shot(page, 'gap-02-legal-custody');
  const sup = await signIn(browser, 'syn.supervisor');
  await reviewPlacement(sup, 'Placement exit', w.caseNumber);
});

test('GAP3: closing checklist grants the guardianship; subsidy rate; approval activates it', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await closingChecklist(page, base);
  await subsidyRate(page, base, shown(agencyDay(DAYS.order)), w.kin.externalId);
  const sup = await signIn(browser, 'syn.supervisor');
  await decideOnStep(
    sup,
    'Guardianship agreement rate review',
    w.caseNumber,
    /^Agreement rate updated: approved\.$/,
  );
  await expectStep(sup, 'Subsidy rate', 'Approved');
  // Activation (GAP3-18…3-20): active from the order date; the child's program is guardianship assistance.
  await page.goto(`${base}/application`);
  await expect(page.getByText(`Active since ${shown(agencyDay(DAYS.order))}`).first()).toBeVisible();
  await caseTab(page, caseUrl, 'Overview');
  const programs = page.getByRole('table', { name: 'Program assignments' });
  await expect(programs.getByRole('row').filter({ hasText: w.childName }).first()).toContainText(
    'Guardianship assistance',
  );
  await caseTab(page, caseUrl, 'Permanency');
  await expect(
    page
      .getByRole('table', { name: 'Permanency plans' })
      .getByRole('row')
      .filter({ hasText: w.childName })
      .first(),
  ).toContainText('active guardianship assistance since');
  await shot(page, 'gap-03-active');
});

test('GAP4: annual review with the ten questions; supervisor approves', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await annualReview(page, base);
  const sup = await signIn(browser, 'syn.supervisor');
  await decideOnStep(
    sup,
    'Guardianship annual review',
    w.caseNumber,
    /^Annual review approved successfully\.$/,
    /^Review the annual review of /,
  );
  await expect(sup.getByRole('table', { name: 'Annual reviews' }).getByRole('row').nth(1)).toContainText(
    'Approved',
  );
});

test('GAP4: re-entry: system suspension, the overlap refusal, suspension moved and approved, placement', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await caseTab(page, caseUrl, 'Court');
  await endCustody(page, w.childName, 'Custody and Guardianship to Relative', REENTRY.removal);
  await addCustody(page, w.childName, 'shelter-care-agency', 'Shelter care order to agency', REENTRY.removal);
  await reentryRemoval(page, caseUrl, w.childName, REENTRY.removal);
  await approveRemovalsOnCase(await signIn(browser, removalApprover()), caseUrl, 1);
  // GAP4-7: the system suspension, removal + 30 days, approved as it is created.
  await page.goto(`${base}/suspension`);
  const suspensions = page
    .getByRole('region', { name: '7. Suspension' })
    .getByRole('table', { name: 'Suspension' });
  const system = suspensions
    .getByRole('row')
    .filter({ hasText: 'Child entered out-of-home placement (system generated)' });
  await expect(system).toContainText(shown(agencyDay(REENTRY.removal - 30)));
  await expect(system).toContainText('Approved');
  // GAP4-8 (Q11): the placement overlaps the agreement before the approved suspension: refused.
  const placement = {
    child: w.childName,
    provider: w.foster.name,
    providerId: w.foster.externalId,
    structure: 'regular-foster-care',
    relationship: 'non-relative',
    daysAgo: REENTRY.placement,
  };
  const refused = await sendPlacement(page, caseUrl, placement);
  await expect(refused).toContainText('Placement date is overlapping with the guardianship agreement date.');
  await shot(page, 'gap-04-overlap');
  // The worker moves the suspension start to the placement date; until approved the old dates stand.
  await changeSuspension(page, base, {
    fromDaysAgo: REENTRY.placement,
    note: 'SYN: start moved to the placement date.',
  });
  await expect(page.getByRole('table', { name: 'Suspension' })).toContainText('In force:');
  const sup = await signIn(browser, 'syn.supervisor');
  await decideOnStep(sup, 'Guardianship suspension review', w.caseNumber, /^Suspension approved\.$/);
  const ok = await sendPlacement(page, caseUrl, placement);
  await expect(ok).toHaveCount(0);
  await reviewPlacement(sup, 'Placement', w.caseNumber);
});

test('GAP4: return to the guardians, suspension ended and approved; the agreement stays active', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await permanentExit(page, caseUrl, {
    provider: w.foster.name,
    daysAgo: REENTRY.home,
    reason: 'reunification',
  });
  await endCustody(page, w.childName, 'Shelter care order to agency', REENTRY.home);
  await addCustody(
    page,
    w.childName,
    'custody-guardianship-relative',
    'Custody and Guardianship to Relative',
    REENTRY.home,
    {
      name: w.kin.caregivers[0],
      relationship: 'Maternal Aunt',
    },
  );
  const sup = await signIn(browser, 'syn.supervisor');
  await reviewPlacement(sup, 'Placement exit', w.caseNumber);
  await changeSuspension(page, base, {
    toDaysAgo: REENTRY.home,
    note: 'SYN: the child is home with the guardians.',
  });
  await decideOnStep(sup, 'Guardianship suspension review', w.caseNumber, /^Suspension approved\.$/);
  const row = sup.getByRole('table', { name: 'Suspension' }).getByRole('row').nth(1);
  await expect(row).toContainText(shown(agencyDay(REENTRY.home)));
  await expect(row).toContainText('Approved');
  // An approved, ended suspension cannot be edited; the agreement stays active.
  await expect(row.getByRole('button', { name: /^Edit the suspension/ })).toHaveCount(0);
  await page.goto(`${base}/agreement`);
  await expect(page.getByRole('region', { name: 'Guardianship agreement', exact: true })).toContainText(
    'Approved',
  );
  await shot(page, 'gap-05-home');
});

test('279: switch the guardian (both guardians have their own provider ID); supervisor approves', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await switchGuardian(page, base, w.kin.externalId, w.kinTwo.externalId);
  const sup = await signIn(browser, 'syn.supervisor');
  await decideOnStep(sup, 'Guardianship switch review', w.caseNumber, /approved/i);
  // The current rate ends on the switch date; the worker is told to add one for the new primary.
  await page.goto(`${base}/agreement`);
  await expect(page.getByText('Next step: add a rate period for the new primary guardian')).toBeVisible();
  await shot(page, 'gap-06-switch');
});
