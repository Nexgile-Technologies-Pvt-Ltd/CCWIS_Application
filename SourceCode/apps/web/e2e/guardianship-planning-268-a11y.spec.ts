import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { APPROVALS, PERSONS } from './fixtures-cps-ir';
import { GUARDIANSHIP_PLANNING, GUARDIANSHIP_STEPS } from './fixtures-adoption';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 268 (GAP1-18, GAP1-26, GAP1-27, GAP2-7, GAP2-13, GAP3-14): the guardianship planning
 * page: the seven-step stepper with each status, the step order (a locked step says which step to
 * complete first), a step not yet in the product, the planning rail, the inbox's "Guardianship and
 * adoption" tab and its deep link to the step, and Proceed for a child with no guardianship yet.
 * Zero WCAG 2.2 AA violations. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const GID = GUARDIANSHIP_PLANNING.id;
const at = (step: string) => `/app/casework/cases/${CASE_ID}/guardianship/${GID}/${step}`;
const stepper = (page: Page) => page.getByRole('navigation', { name: 'Guardianship planning steps' });

async function openRail(page: Page) {
  const toggle = page.getByRole('button', { name: 'Show guardianship at a glance' });
  if (await toggle.isVisible()) await toggle.click();
}

test('the stepper: seven steps in the video order with their status, the rail and the application', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(at('application'));
  await expect(
    page.getByRole('heading', { name: 'Guardianship planning · Avery Testcase', level: 1 }),
  ).toBeVisible();
  const links = stepper(page).getByRole('link');
  await expect(links).toHaveCount(7);
  for (const [i, name] of [
    'Application',
    'Agreement',
    'Disclosure checklist',
    'Closing checklist',
    'Subsidy rate',
    'Annual review',
    'Suspension',
  ].entries())
    await expect(links.nth(i)).toContainText(name);
  await expect(links.nth(0)).toHaveAttribute('aria-current', 'step');
  await expect(links.nth(0)).toContainText('Approved');
  await expect(links.nth(1)).toContainText('Not yet available');
  await expect(links.nth(3)).toContainText('Not started');
  await expect(page.getByRole('heading', { name: '1. Application', level: 2 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Guardianship application' })).toBeVisible();
  // The header: the child's identity and the guardians.
  await expect(page.getByText('Date of birth', { exact: true })).toBeVisible();
  await openRail(page);
  const rail = page.getByRole('complementary');
  await expect(rail.getByRole('region', { name: 'Planning steps' })).toBeVisible();
  await expect(rail.getByText('7 of 6 months')).toBeVisible();
  await expect(rail.getByText('Turns 18')).toBeVisible();
  await expect(rail.getByText('Disclosure checklist approved')).toBeVisible();
  // No approval waits: no "Waiting for approval" card.
  await expect(rail.getByRole('region', { name: 'Waiting for approval' })).toHaveCount(0);
  await expectAccessible(page);
});

test('a locked step says which step to complete first and cannot be saved', async ({ page }) => {
  await mockApi(page);
  await page.route(`**/api/v1/casework/guardianships/${GID}/steps`, (route) =>
    route.fulfill({
      json: {
        ...GUARDIANSHIP_STEPS,
        caseId: CASE_ID,
        steps: GUARDIANSHIP_STEPS.steps.map((s) =>
          s.key === 'disclosure'
            ? { ...s, status: 'review' }
            : s.key === 'closing'
              ? { ...s, locked: true, lockedReason: 'Complete the disclosure checklist first.' }
              : s,
        ),
        rail: {
          ...GUARDIANSHIP_STEPS.rail,
          pending: [
            {
              step: 'disclosure',
              label: 'Guardianship disclosure checklist review',
              submittedAt: '2026-09-15T10:00:00Z',
              assignedTo: 'SYN Supervisor',
            },
          ],
        },
      },
    }),
  );
  await page.goto(at('closing'));
  await expect(stepper(page).getByRole('link', { name: /Closing checklist/ })).toContainText('Locked');
  const notice = page
    .getByRole('region', { name: '4. Closing checklist' })
    .getByText('Complete the disclosure checklist first.');
  await expect(notice).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save the closing checklist' })).toHaveCount(0);
  await openRail(page);
  await expect(
    page.getByRole('complementary').getByRole('link', { name: 'Guardianship disclosure checklist review' }),
  ).toBeVisible();
  await expectAccessible(page);
});

test('a step not yet in the product shows that it is not yet available', async ({ page }) => {
  await mockApi(page);
  await page.goto(at('agreement'));
  await expect(page.getByRole('heading', { name: '2. Agreement', level: 2 })).toBeVisible();
  await expect(page.getByText('Agreement is not yet available')).toBeVisible();
  await expectAccessible(page);
});

test('the inbox groups guardianship items and its link opens the step', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/work/approvals', (route) =>
    route.fulfill({
      json: [
        ...APPROVALS,
        {
          ...APPROVALS[1],
          id: 'ap-gap-1',
          kind: 'casework.gap-disclosure',
          title: 'Guardianship disclosure review · SC-26-00042',
          summary: 'Guardianship disclosure review',
          link: at('disclosure'),
          group: 'guardianship-adoption',
          event: 'Guardianship disclosure review',
          subjectType: 'casework.guardianship',
          subjectId: GID,
        },
      ],
    }),
  );
  await page.goto('/app/work/approvals');
  const tabs = page.getByRole('tablist', { name: 'Which approvals' });
  await tabs.getByRole('tab', { name: /^Guardianship and adoption pending approval/ }).click();
  const grid = page.getByRole('table').first();
  await expect(grid.getByText('Guardianship disclosure review', { exact: true })).toBeVisible();
  await expectAccessible(page);
  await grid.getByRole('link', { name: 'SC-26-00042' }).click();
  await expect(stepper(page).getByRole('link', { name: /Disclosure checklist/ })).toHaveAttribute(
    'aria-current',
    'step',
  );
  await expect(page.getByRole('region', { name: 'Guardianship disclosure checklist' })).toBeVisible();
});

test('Proceed for a child with no guardianship yet offers to start planning', async ({ page }) => {
  await mockApi(page);
  await page.route(`**/api/v1/casework/cases/${CASE_ID}/guardianships`, (route) =>
    route.fulfill({ json: [] }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}/guardianship?child=${PERSONS.child.id}`);
  await expect(page.getByText('No guardianship for Avery Testcase')).toBeVisible();
  await expectAccessible(page);
});
