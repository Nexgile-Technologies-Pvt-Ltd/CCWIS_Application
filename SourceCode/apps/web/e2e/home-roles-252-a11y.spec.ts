import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { mockRole } from './fixtures-home-252';
import { showRail } from './rail';

/**
 * Increment 252 (look rollout, home dashboards): every role's Workspace but intake (increment 224)
 * on the look kit: the greeting, the role's tinted KPI tiles, Next up grouped Overdue / Coming up
 * and the rail (week, workload donut, priority alerts, the role's recent items, useful links).
 * Desktop runs at 1440px; tablets at 1024 and 768; the phone at 390. Synthetic data only.
 */
// Each test runs axe over a full Workspace; under many parallel workers that takes longer than 30 s.
test.describe.configure({ timeout: 120_000 });

async function open(page: Page, role: string): Promise<void> {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await mockRole(page, role);
  await page.goto('/app/home');
  // The Workspace draws once its lists load (slower when many workers run at once).
  // Mockups 2026-11-06: the supervisor's Workspace is titled instead of greeted.
  await expect(
    page.getByRole('heading', { level: 1, name: /^(Good |Case Supervisor Workspace)/ }),
  ).toBeVisible({
    timeout: 20_000,
  });
}
const tile = (page: Page, name: string, value: string) =>
  page.getByRole('button', { name: new RegExp(`^${name} ${value}`) });
const rail = (page: Page) => page.getByRole('complementary', { name: 'Your week at a glance' });

/** [role, first name, its own tile, its value, an alert, the recent card's heading, the primary action]. */
const ROLES: [string, string, string, string, RegExp, string, string][] = [
  ['caseworker', 'Case', 'My caseload', '4', /Next step past due/, 'Recent cases', 'My cases'],
  ['service', 'Service', 'My caseload', '2', /Overdue work/, 'Recent cases', 'My service cases'],
  [
    'director',
    'Director',
    'Over the caseload standard',
    '1',
    /Over the caseload standard/,
    'Recent approvals',
    'Team workload',
  ],
  [
    'ivespec',
    'Eligibility',
    'My open determinations',
    '2',
    /Returned for changes/,
    'Recent determinations',
    'IV-E determinations',
  ],
  [
    'ivesup',
    'Eligibility',
    'Determinations to assign',
    '1',
    /Determinations to assign/,
    'Recent determinations',
    'IV-E determinations',
  ],
  [
    'finworker',
    'Fiscal',
    'Validation exceptions',
    '2',
    /Payment runs returned/,
    'Recent payment runs',
    'Payments',
  ],
  [
    'fiscalsup',
    'Fiscal',
    'Payment runs to approve',
    '1',
    /Validation exceptions/,
    'Recent payment runs',
    'Payments',
  ],
  ['qa', 'Review', 'My open reviews', '2', /Reviews returned to you/, 'My reviews', 'QA reviews'],
  [
    'state',
    'Compact',
    'ICPC requests to review',
    '1',
    /ICPC requests to review/,
    'Recent ICPC requests',
    'ICPC requests',
  ],
  ['appeal', 'Appeal', 'My open appeals', '1', /Records past retention/, 'My appeals', 'My appeals'],
];

for (const [role, first, own, value, alert, recent, action] of ROLES)
  test(`the ${role} Workspace: greeting, tiles, Next up and rail`, async ({ page }) => {
    await open(page, role);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      new RegExp(`^Good (morning|afternoon|evening), ${first}$`),
      { timeout: 20_000 },
    );
    await expect(page.getByRole('link', { name: action }).first()).toBeVisible();
    await expect(tile(page, 'Overdue items', '2')).toBeVisible();
    await expect(tile(page, 'Due today', '1')).toBeVisible();
    await expect(tile(page, own, value)).toBeVisible();
    // Next up: the queue's chips, then the Overdue and Coming up groups.
    const chips = page.getByRole('group', { name: 'Show in my work' });
    await expect(chips.getByRole('button', { name: 'All 6' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Overdue (2)' })).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('button', { name: 'Coming up (4)' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Open Face-to-face contact/ })).toBeVisible();
    await showRail(page, 'Your week at a glance');
    const r = rail(page);
    await expect(r.getByRole('heading', { name: 'My week at a glance' })).toBeVisible();
    await expect(r.getByRole('list', { name: /^Workload summary: 6 Total tasks$/ })).toBeVisible();
    await expect(r.getByRole('link', { name: alert })).toBeVisible();
    await expect(r.getByRole('heading', { name: recent })).toBeVisible();
    await expect(r.getByRole('heading', { name: 'Useful links' })).toBeVisible();
    await expectAccessible(page);
  });

test('a role tile shows the records it counted; chips and groups work by keyboard', async ({ page }) => {
  await open(page, 'fiscalsup');
  const runs = tile(page, 'Payment runs to approve', '1');
  await runs.click();
  await expect(runs).toHaveAttribute('aria-pressed', 'true');
  const drill = page.getByRole('region', { name: 'Payment runs to approve' });
  await expect(drill.getByRole('link', { name: 'Run for 2026-09' })).toBeVisible();
  await expectAccessible(page);
  await drill.getByRole('button', { name: 'Close' }).click();
  await expect(drill).toHaveCount(0);

  const chips = page.getByRole('group', { name: 'Show in my work' });
  await chips.getByRole('button', { name: /^Recently completed/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Recently completed (1)' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^View Initial contact/ })).toBeVisible();
  await chips.getByRole('button', { name: /^All/ }).click();
  await page.getByRole('button', { name: 'Overdue (2)' }).click();
  await expect(page.getByRole('link', { name: /^Open Face-to-face contact/ })).toBeHidden();
});

test('the admin Workspace has no role tile and lists recently completed work', async ({ page }) => {
  await open(page, 'admin');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/, Admin$/);
  await expect(page.getByRole('button', { name: /^Waiting for your supervisor 1/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Awaiting your approval/ })).toHaveCount(0);
  await showRail(page, 'Your week at a glance');
  await expect(rail(page).getByRole('heading', { name: 'Recently completed' })).toBeVisible();
  await expectAccessible(page);
});

test('the supervisor keeps the intake summary, assign inbox and team lists; others without intakes do not get them', async ({
  page,
}) => {
  await open(page, 'supervisor');
  await expect(tile(page, 'Reports waiting for screening', '1')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Intake summary', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Assign case/ })).toBeVisible();
  await showRail(page, 'Your week at a glance');
  // UI refresh phase 2 (approved 2026-11-09): the team and case-list panels sit in the main column, under the
  // work queue, in the 'Team and caseload' band; the rail keeps the time-sensitive items.
  const band = page.getByRole('region', { name: 'Team and caseload' });
  for (const name of ['Team at a glance', 'Team cases', 'My service cases'])
    await expect(band.getByRole('heading', { name })).toBeVisible();
  await expect(rail(page).getByRole('link', { name: /Screening decisions past due/ })).toBeVisible();
  await expectAccessible(page);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await open(page, 'state');
  await expect(tile(page, 'ICPC requests to review', '1')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Intake summary', exact: true })).toHaveCount(0);
});
