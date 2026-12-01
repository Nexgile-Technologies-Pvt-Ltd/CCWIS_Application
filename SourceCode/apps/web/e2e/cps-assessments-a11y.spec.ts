import { expect, type Page, test } from '@playwright/test';
import { CASE, PERSONS } from './fixtures-cps-ir';
import { ASSESSMENT_CASE, ASSESSMENT_CODES, MFIRA_FORM, SAFE_C_GRID_FORM } from './fixtures-assessments';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 147 (CPS-IR video v1 @43m38s–58m30s): the assessment grid with view, edit, delete and
 * history; the MFIRA index scored live with the total and the final risk level; prefilled header
 * fields; the SAFE-C child grid with age and client id; Save as draft; the supervisor's review with
 * "Please select Assessment Status".
 */
async function mockAssessments(page: Page, posts: unknown[]): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/work/forms/cps-ir.mfira') return route.fulfill({ json: MFIRA_FORM });
    if (path === '/work/forms/cps-ir.safe-c') return route.fulfill({ json: SAFE_C_GRID_FORM });
    if (path === `/investigation/cases/${CASE.id}/assessments` && route.request().method() === 'POST') {
      posts.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { id: 'as-new', result: null } });
    }
    if (path === `/investigation/cases/${CASE.id}`) return route.fulfill({ json: ASSESSMENT_CASE });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && ASSESSMENT_CODES[code]) return route.fulfill({ json: ASSESSMENT_CODES[code] });
    return route.fallback();
  });
}

test('MFIRA: prefilled header and members, item scores and total live, final risk level, save as draft', async ({
  page,
}) => {
  const posts: unknown[] = [];
  await mockAssessments(page, posts);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Instrument').selectOption('mfira');
  await expect(page.getByLabel('Date Time Assessment Initiated (required)')).not.toHaveValue('');
  await expect(page.getByLabel('Head Of Household Name')).toHaveValue('Jordan Testcase');
  await expect(page.getByLabel('CPS/Service Case ID')).toHaveValue('CPS-26-00001');
  const members = page.getByRole('table', { name: 'Household members' });
  await expect(members.getByLabel('Relationship, row 2')).toHaveValue('Self');
  await page.getByRole('group', { name: '1. Current Report is for' }).getByLabel('Neglect').check();
  await page.getByRole('group', { name: '2. Prior CPS Response (IR/AR)' }).getByLabel('Yes').check();
  await page
    .getByRole('group', { name: /^12\. / })
    .getByLabel('Yes')
    .check();
  await page.getByRole('group', { name: 'Alcohol or drugs' }).getByLabel('Drugs').check();
  await page
    .getByRole('group', { name: 'Drugs (Select one)' })
    .getByLabel('Not engaged in treatment')
    .check();
  const total = page.getByRole('status').filter({ hasText: 'Total score' });
  await expect(total).toContainText('Neglect Score: 2');
  await expect(total).toContainText('Abuse Score: 1');
  await expect(page.getByRole('table').filter({ hasText: 'Risk Level' })).toBeVisible();
  const final = page.getByRole('group', { name: 'FINAL RISK LEVEL' });
  await expect(final.getByRole('radio', { name: 'Moderate' })).toBeChecked();
  await expect(final.getByRole('radio', { name: 'Moderate' })).toBeDisabled();
  await page.getByRole('group', { name: '1. Synthetic policy override' }).getByLabel('Yes').check();
  await expect(final.getByRole('radio', { name: 'Very high' })).toBeChecked();
  await expect(page.getByLabel('Case Worker Name')).toHaveValue('SYN Admin One');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByText('Form saved', { exact: true })).toBeVisible();
  expect(posts[0]).toMatchObject({ type: 'mfira', draft: true, answers: { drugsStatus: 'not-engaged' } });
});

test('SAFE-C: one form for several children, age and client id from the person, prefilled header', async ({
  page,
}) => {
  const posts: unknown[] = [];
  await mockAssessments(page, posts);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Instrument').selectOption('safe-c');
  await expect(page.getByLabel('Relationship')).toHaveValue('Mother');
  await page.getByRole('button', { name: '+ ADD ANOTHER' }).click();
  const grid = page.getByRole('table', { name: 'Children assessed' });
  await grid.getByLabel('Child Name, row 1').selectOption(PERSONS.child.id);
  await expect(grid.getByLabel('Client ID, row 1')).toHaveValue(PERSONS.child.personNumber);
  await expect(page.getByRole('group', { name: 'Caregiver(S)' }).getByLabel('Jordan Testcase')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Assessment submitted to your supervisor.')).toBeVisible();
  expect(posts[0]).toMatchObject({
    type: 'safe-c',
    answers: { children: [{ child: PERSONS.child.id, clientId: PERSONS.child.personNumber }] },
  });
});

test('grid actions, history and the supervisor review needs an Assessment Status', async ({ page }) => {
  await mockAssessments(page, []);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  const grid = page.getByRole('table', { name: 'Assessments on this case' });
  await expect(grid.getByRole('button', { name: /Edit Family Risk Assessment/ })).toBeVisible();
  await expect(grid.getByRole('button', { name: /Delete Family Risk Assessment draft/ })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Review' })).toBeVisible();
  await grid.getByRole('button', { name: /View Safety Assessment/ }).click();
  // Video 9 (A-7): the History lists the status words, not the codes.
  await expect(page.getByRole('table', { name: 'History' })).toContainText('Review');
  await expect(page.getByRole('table', { name: 'History' })).not.toContainText('submitted');
  await expect(page.getByRole('button', { name: /Print or download/ })).toBeVisible();
  // Increment 223: Download saves the server-generated PDF of the CPS assessment.
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download file Safety Assessment/ }).click();
  expect((await saved).suggestedFilename()).toBe('SYN-assessment.pdf');
  await expect(page.getByRole('status').filter({ hasText: 'Downloaded SYN-assessment.pdf.' })).toBeVisible();
  await page.getByRole('button', { name: 'Submission' }).click();
  await expect(page.getByText('Please select Assessment Status')).toBeVisible();
  await expectAccessible(page);
});
