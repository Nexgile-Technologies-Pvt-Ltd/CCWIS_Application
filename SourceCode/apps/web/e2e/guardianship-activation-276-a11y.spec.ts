import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { GUARDIANSHIP_PLANNING, GUARDIANSHIP_STEPS } from './fixtures-adoption';
import { SERVICE_CASE_ROWS } from './fixtures-casework';
import { PERSONS } from './fixtures-cps-ir';
import { mockRole } from './fixtures-home-252';
import { PERMANENCY_PLAN, SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 276 (GAP2-4, GAP3-7, GAP3-18, GAP3-19, GAP3-20, GAP4-23): once the first guardianship
 * rate is approved the guardianship is active: "Active since" on the planning header and rail,
 * "(active guardianship assistance)" on the plan row, and the case program "Guardianship
 * assistance, Out of Home" with its code on the case header and the My Service Case list. Zero WCAG
 * 2.2 AA violations. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const GID = GUARDIANSHIP_PLANNING.id;
const ACTIVE_ON = '2026-01-29';
const PROGRAMS = { programAreas: ['guardianship-assistance', 'out-of-home'], programCode: 'GA/OOH' };
const PROGRAM_AREA = [
  { key: 'out-of-home', label: 'Out of Home' },
  { key: 'guardianship-assistance', label: 'Guardianship assistance' },
];

async function codeTables(page: Page, extra: Record<string, unknown[]> = {}) {
  for (const [table, values] of Object.entries({ 'program-area': PROGRAM_AREA, ...extra }))
    await page.route(`**/api/v1/config/code-tables/${table}/values`, (route) =>
      route.fulfill({ json: values }),
    );
}

async function openRail(page: Page, name: string) {
  const toggle = page.getByRole('button', { name: `Show ${name}` });
  if (await toggle.isVisible()) await toggle.click();
}

test('the planning page shows the guardianship active since its start (GAP3-20)', async ({ page }) => {
  await mockApi(page);
  await page.route(`**/api/v1/casework/guardianships/${GID}/steps`, (route) =>
    route.fulfill({
      json: { ...GUARDIANSHIP_STEPS, caseId: CASE_ID, status: 'finalised', activeOn: ACTIVE_ON },
    }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}/guardianship/${GID}/application`);
  await expect(page.getByText('Active since Jan 29, 2026').first()).toBeVisible();
  await openRail(page, 'guardianship at a glance');
  const card = page.getByRole('complementary').getByRole('region', { name: 'Guardianship assistance' });
  await expect(card.getByText('Active since Jan 29, 2026')).toBeVisible();
  await expect(card.getByText(/out of home ended that day/)).toBeVisible();
  await expectAccessible(page);
});

test('the planning page has no active state before the first rate is approved', async ({ page }) => {
  await mockApi(page);
  await page.route(`**/api/v1/casework/guardianships/${GID}/steps`, (route) =>
    route.fulfill({ json: { ...GUARDIANSHIP_STEPS, caseId: CASE_ID, activeOn: null } }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}/guardianship/${GID}/application`);
  await expect(page.getByRole('heading', { name: '1. Application', level: 2 })).toBeVisible();
  await expect(page.getByText(/^Active since/)).toHaveCount(0);
});

test('the plan row and the case header show the active guardianship assistance (GAP2-4, GAP3-7, GAP3-19)', async ({
  page,
}) => {
  await mockApi(page);
  await codeTables(page, {
    'permanency-goal': [
      { key: 'guardianship-relative', label: 'Guardianship by a relative' },
      { key: 'guardianship-non-relative', label: 'Guardianship by a non-relative' },
    ],
  });
  await page.route(`**/api/v1/casework/cases/${CASE_ID}`, (route) =>
    route.fulfill({ json: { ...SERVICE_CASE_IN_CARE, programArea: 'out-of-home', ...PROGRAMS } }),
  );
  await page.route(`**/api/v1/casework/cases/${CASE_ID}/permanency`, (route) =>
    route.fulfill({
      json: [
        {
          ...PERMANENCY_PLAN,
          id: 'SYN-pp-276',
          childPersonId: PERSONS.child.id,
          primaryGoal: 'guardianship-relative',
          concurrentGoal: 'guardianship-non-relative',
          status: 'approved',
          proceed: 'guardianship',
          activeGuardianshipOn: ACTIVE_ON,
        },
      ],
    }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await expect(page.getByText('GA/OOH · Guardianship assistance, Out of Home').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Permanency' }).click();
  const grid = page.getByRole('table', { name: 'Permanency plans' });
  await expect(grid.getByText('(active guardianship assistance since Jan 29, 2026)')).toBeVisible();
  await expectAccessible(page);
});

test('My Service Case lists both programs in the program area column (GAP3-18, GAP4-23)', async ({
  page,
}) => {
  await mockRole(page, 'caseworker');
  await codeTables(page);
  const [first, ...rest] = SERVICE_CASE_ROWS;
  await page.route('**/api/v1/casework/cases?scope=*', (route) =>
    route.fulfill({ json: [{ ...first, programArea: 'out-of-home', ...PROGRAMS }, ...rest] }),
  );
  await page.goto('/app/my-cases');
  await page
    .getByRole('group', { name: 'Which case list' })
    .getByRole('button', { name: /^My Service Case/ })
    .click();
  const svc = page.getByRole('region', { name: /^My Service Case/ });
  await expect(svc.getByRole('cell', { name: 'Guardianship assistance, Out of Home' })).toBeVisible();
  await expectAccessible(page);
});
