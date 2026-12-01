import { expect, test } from '@playwright/test';
import {
  adoptionAgreement,
  adoptionPlan,
  adoptionPlanning,
  adoptionRate,
  agencyMatchAndPlace,
  approveAdoptionAgreement,
  approveBreakTheLink,
  approvePlanning,
  breakTheLink,
  createAdoptionCase,
  finaliseAdoption,
  proceedToAdoption,
  tprDetail,
  tprRecommendation,
  unknownParentTpr,
} from './adoption-steps';
import {
  addCustody,
  concludedHearing,
  concludeScheduledHearing,
  decideOnStep,
  endCustody,
  permanentExit,
  recordOrder,
} from './gap-steps';
import {
  agencyDay,
  approveOne,
  caseTab,
  closeOpened,
  PASSWORD,
  randomFamily,
  reviewPlacement,
  shot,
  signIn,
} from './live-session';
import { type WalkChild, type WalkHome, walkScenario } from './walk-scenario';

/**
 * Increment 287: the adoption live walk, the "Adoption" training video end to end (gap analysis
 * §2.2, rows ADP1–ADP4), through the real UI on the local stack. The video's preconditions (a child
 * removed and placed in a pre-adoptive home for more than six months, with the agency's
 * post-placement visits) come from `tools/seed-scenarios-dev.mjs adoption-walk` through the API
 * under this run's letters. Then, caseworker and supervisor in turn: permanency plan → approval →
 * Proceed → court: TPR petition, hearing concluded with the adoption hearing scheduled, TPR granted
 * order with the TPR detail, legal custody to the agency → TPR recommendation → the unknown parent's
 * TPR → planning sub-steps (efforts, emotional ties, narrative, disclosure) → approval → the
 * product's agency steps (family confirmed, pre-adoptive placement confirmed; Q12) → adoption
 * subsidy agreement → approval → rate → approval → adoption hearing concluded, decree, custody
 * "Final Decree of Adoption" → finalise (Q12) → placement exit at the agreement start → approval →
 * break the link → approval (the plan ends, Q3) → Create the adoption case (the worker picks the
 * worker, Q2) → the adoption case: Agreement documents, annual review and its approval,
 * suspensions, payments. The IV-E applicable child assessment is optional (Q5, off) and not walked.
 * Synthetic data only.
 */
test.describe.configure({ mode: 'serial' });

type Adoption = WalkChild & { family: WalkHome };
const DAYS = { tprPetition: 62, tprServed: 61, tpr: 60, decree: 10, start: 8 } as const;

let w: Adoption;
let caseUrl: string;
let base: string;
let adoptionCaseUrl: string;

test.beforeAll(() => {
  test.setTimeout(300_000);
  expect(PASSWORD, 'Set DEV_USER_PASSWORD (from the git-ignored .env)').not.toBe('');
  w = walkScenario<Adoption>('adoption-walk', randomFamily());
  caseUrl = `/app/casework/cases/${w.caseId}`;
});

test.afterEach(async () => {
  await closeOpened();
});

test('ADP1: permanency plan of adoption, approval, Proceed into adoption planning', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await adoptionPlan(page, caseUrl, w.childName, w.parentName);
  await approveOne(
    await signIn(browser, 'syn.supervisor'),
    'Permanency plan v1',
    w.caseNumber,
    'Adoption by a non-relative (concurrent Adoption by a relative)',
  );
  base = await proceedToAdoption(page, caseUrl, w.childName);
  await shot(page, 'adp-01-planning');
});

test('ADP1-2: court: TPR petition and hearing, TPR granted with its detail, custody to the agency', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await concludedHearing(page, caseUrl, {
    child: w.childName,
    otherClients: [w.parentName],
    petitionType: 'guardianship-tpr',
    hearingType: 'tpr-guardianship-uncontested',
    daysAgo: DAYS.tpr,
    notes: 'SYN: parental rights terminated; adoption hearing set.',
    // "Is there another court hearing scheduled?" Yes: the adoption hearing (held 10 days ago).
    next: { type: 'adoption', inDays: -DAYS.decree },
  });
  await recordOrder(page, caseUrl, {
    hearingType: 'tpr/guardianship - uncontested',
    outcome: 'TPR Granted',
    daysAgo: DAYS.tpr,
    plan: 'Adoption by a non-relative',
    details: 'SYN: parental rights of the mother terminated.',
  });
  await tprDetail(page, DAYS.tprServed);
  await endCustody(page, w.childName, 'Committed to the agency', DAYS.tpr);
  await addCustody(page, w.childName, 'guardianship-to-agency', 'Guardianship to the agency', DAYS.tpr);
  await shot(page, 'adp-02-court-tpr');
});

test('ADP1-2: TPR recommendation, the unknown parent’s TPR, legal custody stop', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await tprRecommendation(page, base);
  await page.goto(`${base}/legal-custody`);
  await expect(
    page
      .getByRole('table', { name: 'Legal custody' })
      .getByRole('row')
      .filter({ hasText: 'Guardianship to the agency' }),
  ).toContainText('Current');
  await unknownParentTpr(page, base, DAYS.tprPetition, DAYS.tpr);
});

test('ADP2-3: adoption planning sub-steps and the disclosure; supervisor approves the planning', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await adoptionPlanning(page, base, w.family.name);
  await approvePlanning(await signIn(browser, 'syn.supervisor'), w.caseNumber);
  // Q12: the product's agency steps (on by default) confirm the family and the placement.
  await agencyMatchAndPlace(page, base, w.family.name);
  await shot(page, 'adp-03-planning-approved');
});

test('ADP3: adoption subsidy agreement and rate, each approved by the supervisor', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await adoptionAgreement(page, base, {
    startDaysAgo: DAYS.start,
    signedDaysAgo: 12,
    acceptedDaysAgo: 14,
    family: w.family.name,
    familyId: w.family.externalId,
  });
  const sup = await signIn(browser, 'syn.supervisor');
  await approveAdoptionAgreement(sup, w.caseNumber);
  await adoptionRate(page, base, DAYS.start);
  await decideOnStep(
    sup,
    'Adoption agreement rate review',
    w.caseNumber,
    /^Agreement rate updated: approved\.$/,
  );
  await expect(
    sup.getByRole('table', { name: 'Adoption subsidy rates' }).getByRole('row').nth(1),
  ).toContainText('Approved');
});

test('ADP3-4: adoption decree, custody "Final Decree of Adoption", finalised, exit at the agreement start', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await concludeScheduledHearing(page, caseUrl, {
    child: w.childName,
    type: 'Adoption',
    daysAgo: DAYS.decree,
    notes: 'SYN: adoption granted; no further involvement.',
  });
  await recordOrder(page, caseUrl, {
    hearingType: 'adoption',
    outcome: 'Adoption Granted',
    daysAgo: DAYS.decree,
    plan: 'Adoption by a non-relative',
    details: 'SYN: final decree of adoption.',
  });
  await endCustody(page, w.childName, 'Guardianship to the agency', DAYS.decree);
  await addCustody(page, w.childName, 'final-decree-adoption', 'Final Decree of Adoption', DAYS.decree, {
    name: w.family.caregivers[0],
    relationship: 'Adoptive parent',
  });
  await finaliseAdoption(page, base);
  // ADP4-11: the exit is the agreement start (no overlap of care and subsidy); "No" to the Court tab.
  await permanentExit(page, caseUrl, {
    provider: w.family.name,
    daysAgo: DAYS.start,
    reason: 'adoption-non-relative',
  });
  await reviewPlacement(await signIn(browser, 'syn.supervisor'), 'Placement exit', w.caseNumber);
  await shot(page, 'adp-04-exit');
});

test('ADP4: break the link, approval ends the plan (Q3), Create the adoption case (Q2)', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await breakTheLink(page, base, w.family.name, DAYS.decree);
  await approveBreakTheLink(await signIn(browser, 'syn.supervisor'), base);
  // Q3: the plan ended as goal achieved; no new plan on the birth record.
  await caseTab(page, caseUrl, 'Permanency');
  await expect(
    page
      .getByRole('table', { name: 'Permanency plans' })
      .getByRole('row')
      .filter({ hasText: w.childName })
      .first(),
  ).not.toContainText('Current plan');
  adoptionCaseUrl = await createAdoptionCase(page, base, 'SYN Case Worker');
  expect(adoptionCaseUrl).toMatch(/\/app\/casework\/cases\//);
  await shot(page, 'adp-05-adoption-case-created');
});

test('ADP4: the adoption case: Agreement documents, annual review approved, suspensions, payments', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(adoptionCaseUrl);
  await expect(page.getByText('Adoption case', { exact: true }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Agreement documents', exact: true }).click();
  const menu = page.getByRole('tablist', { name: 'Agreement documents tabs' });
  for (const name of [
    'Subsidy agreement',
    'Subsidy rates',
    'Annual reviews',
    'Suspension of payments',
    'Agreement changes',
    'Subsidy downloads',
  ])
    await expect(menu.getByRole('tab', { name })).toHaveCount(1);
  // D11: the agreement moved with its data.
  await expect(page.getByText(w.family.externalId).first()).toBeVisible();
  await menu.getByRole('tab', { name: 'Subsidy rates' }).click();
  await expect(page.getByText('$600.00').first()).toBeVisible();
  await menu.getByRole('tab', { name: 'Annual reviews' }).click();
  await page.getByRole('button', { name: 'Annual review' }).click();
  const f = page.getByRole('form', { name: /annual review$/i });
  const qs = f.getByRole('group', { name: 'Questions' }).getByRole('group');
  await expect(qs).toHaveCount(10);
  for (let i = 0; i < 10; i++)
    await qs
      .nth(i)
      .getByRole('radio', { name: [5, 6, 8].includes(i) ? 'No' : 'Yes' })
      .check();
  await f.getByRole('checkbox', { name: 'Completed' }).check();
  await f.getByRole('textbox', { name: /^Adoptive parent 1 sign date/ }).fill(agencyDay(0));
  await f.getByRole('textbox', { name: /^Director sign date/ }).fill(agencyDay(0));
  await f.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Annual review submitted for supervisor approval.')).toBeVisible();
  await decideOnStep(
    await signIn(browser, 'syn.supervisor'),
    'Adoption annual review',
    (await page.getByRole('heading', { level: 1 }).first().innerText()).match(/[A-Z]+-\d{2}-\d{5}/)![0],
    /^Annual review approved successfully\.$/,
    /^Review the annual review of /,
  );
  await menu.getByRole('tab', { name: 'Suspension of payments' }).click();
  await expect(page.getByRole('table', { name: 'Suspension of payments' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Suspension details' })).toBeVisible();
  await page.getByRole('tab', { name: 'Payments', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Payment history', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Child details' })).toContainText('Adoption subsidy');
  await shot(page, 'adp-06-adoption-case');
});
