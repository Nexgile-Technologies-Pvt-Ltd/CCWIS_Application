import { expect, test } from '@playwright/test';
import {
  closeOpened,
  localInput,
  PASSWORD,
  randomFamily,
  removalApprover,
  reviewPlacement,
  shot,
  signIn,
} from './live-session';
import {
  connectAndAssign,
  type CpsCase,
  FIXES_STACKED,
  railItem,
  reportAndUnsafeSafety,
} from './ooh-plans-setup';
import {
  casePlanFull,
  permanencyPlanFull,
  type PlansCase,
  sendAndVersionServicePlan,
  servicePlanFull,
  socialHistoryFull,
  visitationPlanFull,
} from './ooh-plans-services';
import { serviceLogAndPurchases } from './ooh-plans-purchases';
import {
  addPlacement,
  custodyFrom,
  recordCitizenship,
  recordCourtBeforeRemoval,
  recordRemoval,
  approveRemovalsOnCase,
} from './ooh-steps';
import { approveYtp, copyYtp, createYtp, fillYtpSections, sendYtp } from './ooh-ytp-steps';
import { registerVendor } from './removal-finance';
import { newRemovalWalk } from './removal-walk';

/**
 * Demo validation of video 15 ("Out of Home Services" parts 1–3), second half: the ongoing work for a
 * child already placed in out-of-home care. A youth of 15 is removed and placed (the younger sibling
 * stays at home) through Flow 1; then the permanency plan, the social history, the service plan
 * with candidacy, goals and a visitation plan, its approval and a new version, the service log and
 * two purchase authorizations through fiscal payment approval (under and over $1,000), the 0–60 day
 * case plan, the youth transition plan through its meeting, approval and copy, and the right rail's
 * checklists ticking as each is done. Every approval and every system-created record is asserted.
 * Set OOH_WALK_BEFORE_FIXES=1 to run against a stack without this branch's fixes (see
 * ooh-plans-setup.ts). Synthetic users and data only (SYN Aspen Family Home from tools/seed-dev.mjs).
 */
/**
 * To rerun the later steps on a case an earlier run placed, set OOH_WALK_RESUME to
 * "<case url>;<case number>;<family>" and run with `--grep-invert set-up`.
 */
const resume = (process.env['OOH_WALK_RESUME'] ?? '').split(';');
const family = resume[2] || randomFamily();
const c: PlansCase = {
  caseUrl: '',
  caseNumber: '',
  youth: `Hazel ${family}`,
  younger: `Juniper ${family}`,
  parent: `Rowan ${family}`,
  family,
};
const PROVIDER = 'SYN Aspen Family Home';
let cps: CpsCase = { reportUrl: '', investigationUrl: '', investigationNumber: '' };
let caseUrl = resume[0] ?? '';
let caseNumber = resume[1] ?? '';
const current = (): PlansCase => ({ ...c, caseUrl, caseNumber });

test.afterEach(closeOpened);
test.describe.configure({ mode: 'serial' });
// A missing control fails in 30 seconds instead of holding the step to its whole timeout.
test.use({ actionTimeout: 30_000 });
test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

test('set-up 1: a CPS IR report on a youth of 15 and a sibling of 6; Unsafe and accepted', async ({
  browser,
}) => {
  cps = await reportAndUnsafeSafety(browser, c);
});

test('set-up 2: Case Connect; the supervisor creates and assigns the service case', async ({ browser }) => {
  ({ caseUrl, caseNumber } = await connectAndAssign(browser, cps));
});

test('set-up 3: court, citizenship and the removal of the youth only; the supervisor approves', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await recordCourtBeforeRemoval(page, caseUrl, {
    children: [c.youth],
    hearingHoursAgo: 1,
    nextHearingInDays: 25,
    custodyFrom: custodyFrom(),
  });
  await recordCitizenship(page, caseUrl, c.youth);
  await recordRemoval(page, caseUrl, {
    children: [c.youth],
    caregiver: c.parent,
    removedAt: localInput(6),
    entry: 'foster-home',
    circumstances: ['Neglect'],
    efforts: ['Due to the Emergent Nature of the Situation, Reasonable Efforts could not be made'],
    reasonNotMade: 'imminent-danger',
  });
  const sup = await signIn(browser, removalApprover());
  await approveRemovalsOnCase(sup, caseUrl, 1);
});

test('set-up 4: the youth is placed with the demo provider; the supervisor approves the placement', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await addPlacement(page, caseUrl, {
    children: [c.youth],
    provider: PROVIDER,
    search: { sector: 'public', providerId: 'SYN-PRV-020' },
    structure: 'regular-foster-care',
    relationship: 'non-relative',
    startAt: localInput(5),
    justification: 'SYN: a licensed home in the youth’s school area.',
  });
  await reviewPlacement(await signIn(browser, 'syn.supervisor'), 'Placement', caseNumber, 1);
  await page.goto(caseUrl);
  await expect(
    railItem(page, 'Out-of-home entry checklist', 'Placement or living arrangement'),
  ).toContainText('Done');
  await expect(railItem(page, 'First 60 days', 'Permanency plan')).not.toContainText('Done');
  await shot(page, 'ooh-plans-03-placed');
});

test('B10: the permanency plan, approved in Permanency plan review', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await permanencyPlanFull(browser, page, current());
  await page.goto(caseUrl);
  await expect(railItem(page, 'First 60 days', 'Permanency plan')).toContainText('Done');
  await shot(page, 'ooh-plans-04-permanency');
});

test('B11: the social history of the youth, one record, no approval', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  const recorded = await socialHistoryFull(page, current());
  if (!recorded) {
    test
      .info()
      .annotations.push({ type: 'skipped-before-fixes', description: 'Social history tab (OOH-37 fix)' });
    return;
  }
  await page.goto(caseUrl);
  await expect(railItem(page, 'First 60 days', 'Social history')).toContainText('Done');
  await shot(page, 'ooh-plans-05-social-history');
});

test('B12: the service plan with candidacy, goal, objective, action and the visitation plan', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await servicePlanFull(page, current());
  await visitationPlanFull(page, current());
  await page.goto(caseUrl);
  await expect(railItem(page, 'First 60 days', 'Visitation plan')).toContainText('Done');
  await shot(page, 'ooh-plans-06-service-plan');
});

test('B12: the version is sent, approved, and a new version is generated', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await sendAndVersionServicePlan(browser, page, current());
  await page.goto(caseUrl);
  await expect(railItem(page, 'First 60 days', 'Service plan')).toContainText('Done');
  await expect(railItem(page, 'Ongoing requirements', 'Service plan review')).toBeVisible();
  await shot(page, 'ooh-plans-07-versions');
});

test('B13: a vendor service and two purchase authorizations through payment approval', async ({
  browser,
}) => {
  test.setTimeout(360_000);
  const page = await signIn(browser, 'syn.caseworker');
  // OOH-42: the vendor comes from the vendor register; one is registered and activated for this run.
  await registerVendor(browser, { ...newRemovalWalk(), family });
  const numbers = await serviceLogAndPurchases(
    browser,
    page,
    current(),
    PROVIDER,
    `SYN Tutoring ${family} LLC`,
  );
  expect(numbers).toHaveLength(2);
  await page.goto(caseUrl);
  // The service was referred today (its estimated start is tomorrow): it counts from the referral.
  if (FIXES_STACKED)
    await expect(railItem(page, 'Ongoing requirements', 'Service log (payments)')).toContainText('Done');
  await shot(page, 'ooh-plans-08-purchases');
});

test('OOH-45, OOH-46: the 0–60 day case plan, approved by the supervisor', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await casePlanFull(browser, page, current());
  await page.goto(caseUrl);
  await expect(railItem(page, 'First 60 days', 'Case plan (0–60 days)')).toContainText('Done');
  await shot(page, 'ooh-plans-09-case-plan');
});

test('B14: the youth transition plan is created and every section saved', async ({ browser }) => {
  test.setTimeout(300_000);
  const page = await signIn(browser, 'syn.caseworker');
  await createYtp(page, current());
  await fillYtpSections(page, current());
  await shot(page, 'ooh-plans-10-ytp-sections');
});

test('B14: the youth transition plan is sent, approved and copied; the rail ticks it', async ({
  browser,
}) => {
  const page = await signIn(browser, 'syn.caseworker');
  await sendYtp(page, current());
  await approveYtp(browser, current());
  await page.goto(caseUrl);
  await expect(railItem(page, 'Ongoing requirements', 'Youth transition plan (14 and over)')).toContainText(
    'Done',
  );
  await copyYtp(page, current());
  await shot(page, 'ooh-plans-11-ytp-copied');
});

test('B15: the ongoing requirements and the first-60-days list after the walk', async ({ browser }) => {
  const page = await signIn(browser, 'syn.caseworker');
  await page.goto(caseUrl);
  for (const item of ['Permanency plan', 'Service plan', 'Visitation plan', 'Case plan (0–60 days)'])
    await expect(railItem(page, 'First 60 days', item)).toContainText('Done');
  if (FIXES_STACKED) {
    await expect(railItem(page, 'First 60 days', 'Social history')).toContainText('Done');
    await expect(railItem(page, 'Ongoing requirements', 'Service log (payments)')).toContainText('Done');
  }
  await expect(railItem(page, 'Ongoing requirements', 'Youth transition plan (14 and over)')).toContainText(
    'Done',
  );
  // Items with no record yet are "To do" (or overdue), never done.
  await expect(railItem(page, 'Ongoing requirements', 'Face-to-face visit with the child')).not.toContainText(
    'Done',
  );
  await expect(railItem(page, 'Ongoing requirements', 'Case plan review')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ongoing requirements' })).toContainText(/\d+ of \d+ done/);
  await shot(page, 'ooh-plans-12-rail');
});
