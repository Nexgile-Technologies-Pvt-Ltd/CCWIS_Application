import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { PERSONS } from './fixtures-cps-ir';
import {
  EDUCATION_CODES,
  EDUCATION_FORMS,
  EDUCATION_SERVICE_CASE,
  educationContext,
} from './fixtures-education-transition';
import { mockApi } from './mock-api';
import { showRail } from './rail';

/**
 * Increments 207 and 208: the Best Interest Determination for Educational Placement, the
 * Transportation Plan, the Life Skills Assessment and the Supervised Independent Living Arrangement
 * Application opened from the service case (the shipped definitions), with the child's school
 * pre-filled, the "remain" follow-up suggestion and the life skills domain average in the form rail,
 * and zero WCAG 2.2 AA violations. Desktop and the tablet projects. Synthetic data only.
 */
test.skip(({ viewport }) => (viewport?.width ?? 1280) < 768, 'desktop and tablet only');

async function open(page: Page, template: string): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const form = /^\/work\/forms\/(.+)$/.exec(path)?.[1];
    if (form && EDUCATION_FORMS[form]) return route.fulfill({ json: EDUCATION_FORMS[form] });
    if (path === `/casework/cases/${SERVICE_CASE_OPEN.id}/assessment-context`)
      return route.fulfill({ json: educationContext(SERVICE_CASE_OPEN.id) });
    if (path === `/casework/cases/${SERVICE_CASE_OPEN.id}`)
      return route.fulfill({ json: EDUCATION_SERVICE_CASE });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && EDUCATION_CODES[code]) return route.fulfill({ json: EDUCATION_CODES[code] });
    if (path === '/documents') return route.fulfill({ json: [] });
    return route.fallback();
  });
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Assessment to complete').selectOption(template);
}

const steps = (page: Page) => page.getByRole('navigation', { name: 'Form steps' });
const step = (page: Page, name: RegExp) => steps(page).getByRole('button', { name }).click();

test('best interest determination: the student pre-filled, the checklist, "remain" suggests the transportation plan', async ({
  page,
}) => {
  await open(page, 'bid-educational-placement');
  await expect(steps(page).getByRole('button')).toHaveCount(6);
  await expect(steps(page).getByRole('button').last()).toContainText('Sign-off');
  await page.getByRole('button', { name: 'Add student' }).click();
  const grid = page.getByRole('table', { name: "Student's Name" });
  await grid.getByLabel("Student's Name, row 1").selectOption(PERSONS.child.id);
  await expect(grid.getByLabel('DOB, row 1')).toHaveValue(PERSONS.child.birthDate);
  await expect(grid.getByLabel('Current School, row 1')).toHaveValue('SYN Middle School');
  await expectAccessible(page);

  await step(page, /Checklist for Decision Making/);
  await expect(page.getByText('Remaining in the School of Origin Considerations')).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(14);
  await step(page, /Meeting Participants/);
  await expect(page.getByLabel('Parent / head of household')).toHaveValue('Jordan Testcase');
  await step(page, /^\d+ Best Interests Determination$/);
  await expect(page.getByLabel('School name')).toHaveCount(0);
  await page.getByRole('radio', { name: /^It is in the student's best interests to remain/ }).check();
  await expect(page.getByLabel('School name')).toBeVisible();
  await expect(
    page
      .getByRole('group', { name: 'Suggested next step' })
      .getByRole('radio', { name: /Transportation plan/ }),
  ).toBeChecked();
  await showRail(page, 'Case at a glance');
  await expect(page.getByRole('heading', { name: 'Assessment at a glance' })).toBeVisible();
  await expectAccessible(page);
});

test('transportation plan: the LEA determination shows the modification when an option can be modified', async ({
  page,
}) => {
  await open(page, 'transportation-plan-school-of-origin');
  await expect(steps(page).getByRole('button')).toHaveCount(4);
  await expect(
    page.getByText(/The LEA is responsible for implementing the Transportation Plan/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Add student' }).click();
  const grid = page.getByRole('table', { name: 'Student Name' });
  await grid.getByLabel('Student Name, row 1').selectOption(PERSONS.child.id);
  await expect(grid.getByLabel('Student School Name, row 1')).toHaveValue('SYN Middle School');
  await step(page, /The LEA verifies that/);
  await expect(page.locator('textarea[id$="-determinationModification"]')).toHaveCount(0);
  await page
    .getByRole('radio', { name: /^An Existing Transportation Option Can Be Reasonably Modified/ })
    .check();
  await expect(page.locator('textarea[id$="-determinationModification"]')).toBeVisible();
  await expectAccessible(page);
});

test('life skills: five-point items, the domain required message and the domain average in the rail', async ({
  page,
}) => {
  await open(page, 'life-skills');
  await expect(steps(page).getByRole('button')).toHaveCount(5);
  await expect(page.getByText('For youth aged 14 and over in out-of-home care.')).toBeVisible();
  await step(page, /Daily Living/);
  const first = page.getByRole('group', { name: /^1\. I know where to go to get on the internet/ });
  await expect(first.getByRole('radio')).toHaveCount(5);
  await first.getByRole('radio', { name: 'Yes', exact: true }).check();
  await page
    .getByRole('group', { name: /^2\. I can find what I need on the Internet/ })
    .getByRole('radio', { name: 'Mostly Yes' })
    .check();
  await showRail(page, 'Case at a glance');
  const score = page.getByRole('heading', { name: 'Live score' }).locator('..');
  await expect(score).toContainText('Daily Living average');
  await expect(score).toContainText('4.5');
  await expect(
    page.getByText('Are the following statements like me in Daily Living is required').first(),
  ).toBeVisible();
  await expectAccessible(page);
});

test('independent living application: generic label, hours only when employed', async ({ page }) => {
  await open(page, 'sila');
  await expect(steps(page).getByRole('button')).toHaveCount(6);
  await expect(page.getByLabel('Assessment to complete')).toContainText(
    'Supervised Independent Living Arrangement Application',
  );
  await expect(page.getByText('For youth aged 16 to 21.')).toBeVisible();
  await step(page, /Employment and Arrangement/);
  await expect(page.getByLabel('If employed, Hours per week?')).toHaveCount(0);
  await page.getByRole('group', { name: 'Employment status:' }).getByLabel('Part-time').check();
  await expect(page.getByLabel('If employed, Hours per week?')).toBeVisible();
  await expectAccessible(page);
});
