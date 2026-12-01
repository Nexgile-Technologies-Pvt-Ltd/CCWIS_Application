import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { CASE, PERSONS } from './fixtures-cps-ir';
import {
  SAFETY_RISK_CASE,
  SAFETY_RISK_CODES,
  SAFETY_RISK_CONTEXT,
  SAFETY_RISK_FORMS,
} from './fixtures-safety-risk';
import { mockApi } from './mock-api';

/**
 * Increment 211: each rebuilt safety and risk instrument opened from the CPS case page with the real
 * product-default definition — the family risk stepper (steps with icons, running scores, final
 * level and policy override), the reassessment (item scores, recommended decision, planned Close
 * and its follow-up), the in-home safety assessment (Person ID, DV lethality suggestion, MDT date)
 * and the out-of-home one (placement pre-fill, unsafe decision and context). Zero axe violations.
 */
async function open(page: Page, template: string): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const form = /^\/work\/forms\/([^/]+)$/.exec(path)?.[1];
    if (form && SAFETY_RISK_FORMS[form]) return route.fulfill({ json: SAFETY_RISK_FORMS[form] });
    if (path === `/investigation/cases/${CASE.id}`) return route.fulfill({ json: SAFETY_RISK_CASE });
    if (path === `/investigation/cases/${CASE.id}/assessment-context`)
      return route.fulfill({ json: SAFETY_RISK_CONTEXT });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && SAFETY_RISK_CODES[code]) return route.fulfill({ json: SAFETY_RISK_CODES[code] });
    return route.fallback();
  });
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Instrument').selectOption(template);
}

const yesNo = (page: Page, name: RegExp, answer: 'Yes' | 'No') =>
  page.getByRole('group', { name }).getByRole('radio', { name: answer, exact: true }).check();

test('family risk assessment: five steps with icons, running scores, final risk level', async ({ page }) => {
  await open(page, 'mfira');
  const steps = page.getByRole('navigation', { name: 'Form steps' });
  await expect(steps.getByRole('button')).toHaveCount(5);
  await expect(steps.locator('.step-icon')).toHaveCount(5);
  await expect(steps.getByRole('button').last()).toContainText('Approval');
  await expect(page.getByLabel('The agency is unable to locate the family/child')).toBeVisible();
  await expect(page.getByLabel('Head of Household Name')).toHaveValue('Jordan Testcase');
  await expectAccessible(page);
  await steps.getByRole('button', { name: /Neglect\/Abuse Index/ }).click();
  await page
    .getByRole('group', { name: /^1\. Current report is for/ })
    .getByLabel('Both')
    .check();
  const total = page.getByRole('status').filter({ hasText: 'Total score' });
  await expect(total).toContainText('Neglect Score: 1');
  await expect(total).toContainText('Abuse Score: 1');
  await expectAccessible(page);
  await steps.getByRole('button', { name: /Scoring and Overrides/ }).click();
  const final = page.getByRole('group', { name: 'FINAL RISK LEVEL' });
  await expect(final.getByRole('radio', { name: 'Low' })).toBeChecked();
  await yesNo(page, /^2\. Non-accidental injury to a child younger than 3 years/, 'Yes');
  await expect(final.getByRole('radio', { name: 'Very high' })).toBeChecked();
  await yesNo(page, /^5\. If yes, override risk level/, 'Yes');
  await expect(page.locator('textarea[id$="-discretionaryReason"]')).toBeVisible();
  await expectAccessible(page);
});

test('reassessment: item scores, recommended decision, planned Close and its follow-up', async ({ page }) => {
  await open(page, 'md-family-risk-reassessment');
  await page
    .getByRole('group', { name: /^RR1\. / })
    .getByLabel('Two or more')
    .check();
  await page
    .getByRole('group', { name: /^RR4\. / })
    .getByLabel('Learning disability')
    .check();
  await yesNo(page, /^RR9\. /, 'No');
  await expect(page.getByRole('status').filter({ hasText: 'Total score' })).toContainText('Score: 4');
  await expect(
    page.getByRole('group', { name: 'FINAL RISK LEVEL' }).getByRole('radio', { name: 'Moderate' }),
  ).toBeChecked();
  const recommended = page.getByRole('group', { name: 'RECOMMENDED DECISION' });
  await expect(recommended.getByRole('radio', { name: 'Close' })).toBeChecked();
  await page
    .getByRole('group', { name: /^PLANNED ACTION/ })
    .getByLabel('Close')
    .check();
  await expect(page.getByText('A closing safety assessment is required.')).toBeVisible();
  await expect(
    page
      .getByRole('group', { name: 'Follow-up' })
      .getByRole('radio', { name: 'In-home safety assessment required' }),
  ).toBeChecked();
  await expect(page.locator('textarea[id$="-mismatchReason"]')).toBeVisible();
  await expectAccessible(page);
});

test('in-home safety assessment: Person ID from the child, DV lethality suggestion, MDT date', async ({
  page,
}) => {
  await open(page, 'safe-c');
  await page.getByRole('button', { name: 'ADD ANOTHER' }).first().click();
  const grid = page.getByRole('table', { name: 'Children assessed' });
  await grid.getByLabel('Child Name, row 1').selectOption(PERSONS.child.id);
  await expect(grid.getByLabel('Person ID, row 1')).toHaveValue(PERSONS.child.personNumber);
  await expect(page.getByText('Section V: Protective Capacity')).toBeVisible();
  await expect(page.getByLabel('Caregiver comments')).toBeVisible();
  await yesNo(page, /^11\. Domestic violence exists/, 'Yes');
  await expect(page.getByText(/complete the domestic violence lethality screen/)).toBeVisible();
  await expect(page.getByLabel('Date of Multidisciplinary Team Meeting')).toHaveCount(0);
  await yesNo(page, /^17\. Previous services/, 'Yes');
  await expect(page.getByLabel('Date of Multidisciplinary Team Meeting')).toBeVisible();
  await expect(page.getByLabel('Signed safety plan on the case')).toBeVisible();
  await expectAccessible(page);
});

test('out-of-home safety assessment: placement pre-filled, any NO is unsafe with its context', async ({
  page,
}) => {
  await open(page, 'safe-c-ohp');
  await page.getByRole('button', { name: 'ADD CHILD' }).click();
  const grid = page.getByRole('table', { name: 'Child and placement resource' });
  await grid.getByLabel('Child Name, row 1').selectOption(PERSONS.child.id);
  await expect(grid.getByLabel('Name of Placement Resource, row 1')).toHaveValue('SYN Resource Home');
  await expect(grid.getByLabel('Address, row 1')).toHaveValue('1 Synthetic Way, Testville');
  const decision = page.getByRole('group', { name: 'Unsafe Influences Identified' });
  await expect(decision.getByRole('radio', { name: /Child is Safe/ })).toBeChecked();
  await yesNo(page, /^12\. This child's whereabouts are known/, 'No');
  await expect(decision.getByRole('radio', { name: /Child is Unsafe/ })).toBeChecked();
  await expect(page.getByRole('group', { name: /^If unsafe, choose one/ })).toBeVisible();
  await expectAccessible(page);
});
