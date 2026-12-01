import { expect, type Page, test } from '@playwright/test';
import { CASE } from './fixtures-cps-ir';
import { SAFE_C_CASE, SAFE_C_CODES, SAFE_C_FORM } from './fixtures-safe-c';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 146 (CJAMS SAFE-C sections VI–VII, CPS-IR video v1 @47m54s–50m42s): the decision shown
 * live, the safety plan grid generated from the Yes dangers, the signature grid prefilled with the
 * head of household, the required messages, and the supervisor's read-only view.
 */
async function mockSafeC(page: Page): Promise<void> {
  await mockApi(page);
  // Registered after mockApi, so these answer first.
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/work/forms/cps-ir.safe-c') return route.fulfill({ json: SAFE_C_FORM });
    if (path === `/investigation/cases/${CASE.id}`) return route.fulfill({ json: SAFE_C_CASE });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && SAFE_C_CODES[code]) return route.fulfill({ json: SAFE_C_CODES[code] });
    return route.fallback();
  });
}

test.beforeEach(async ({ page }) => {
  await mockSafeC(page);
});

test('SAFE-C: live decision, plan rows from Yes dangers, signer prefilled, required messages', async ({
  page,
}) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Instrument').selectOption('safe-c');
  const decision = page.getByRole('group', { name: 'Danger Influences Identified:' });
  await expect(decision.getByRole('radio', { name: /Child Is Safe/ })).toBeChecked();
  await expect(decision.getByRole('radio', { name: /Child Is Safe/ })).toBeDisabled();
  await expect(decision.getByRole('radio', { name: 'Child Is Unsafe' })).toBeEnabled();
  await expect(page.getByText('F: DANGER INFLUENCE RESPONSES:')).toBeVisible();

  await page
    .getByRole('group', { name: /2\. Synthetic danger influence two/ })
    .getByLabel('Yes')
    .check();
  await page
    .getByRole('group', { name: /1\. Synthetic danger influence one/ })
    .getByLabel('No')
    .check();
  // Conditionally safe while the plan is written (video @47m54s); one plan row for danger 2.
  await expect(decision.getByRole('radio', { name: /Conditionally Safe/ })).toBeChecked();
  const plan = page.getByRole('table', { name: 'Safety plan' });
  await expect(plan.getByRole('rowheader', { name: /2\. Synthetic danger influence two/ })).toBeVisible();
  await expect(plan.getByRole('rowheader')).toHaveCount(1);
  const signers = page.getByRole('table', { name: 'Signatures' });
  await expect(signers.getByLabel('Name, row 1')).toHaveValue('Jordan Testcase');
  await expect(signers.getByLabel('Title, row 1')).toHaveValue('Alleged maltreator');
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(plan.getByText('Please enter Responsible Parties')).toBeVisible();
  await expect(plan.getByText('Please fill out this field.')).toBeVisible();
  await expectAccessible(page);

  // Refused (no drawn signature) does not count as signed: the system sets unsafe.
  await signers.getByLabel('Refuse to Sign, row 1').check();
  await expect(decision.getByRole('radio', { name: 'Child Is Unsafe' })).toBeChecked();
  await page.getByRole('button', { name: '+ ADD ANOTHER' }).click();
  await expect(signers.getByLabel('Name, row 2')).toBeVisible();
  await page.getByRole('button', { name: 'Remove row 2' }).click();
  await expect(signers.getByLabel('Name, row 2')).toHaveCount(0);
});

test('CW-ASMT-008: a Yes/No answer picked by mistake can be cleared', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Instrument').selectOption('safe-c');
  const question = page.getByRole('group', { name: /1\. Synthetic danger influence one/ });
  await expect(question.getByRole('button', { name: /^Clear selection/ })).toHaveCount(0);
  await question.getByLabel('Yes').check();
  await question.getByRole('button', { name: /^Clear selection/ }).click();
  await expect(question.getByLabel('Yes')).not.toBeChecked();
  await expect(question.getByLabel('No')).not.toBeChecked();
  await expect(question.getByRole('button', { name: /^Clear selection/ })).toHaveCount(0);
  await expectAccessible(page);
});

test('SAFE-C supervisor view: the plan grid and the signature, read-only', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  // Increment 147: View on the assessment grid opens the record and the answers.
  await page.getByRole('button', { name: /^View/ }).first().click();
  const answers = page.locator('#as-view-as-safe-c');
  await expect(
    answers.getByRole('table', { name: 'Safety plan' }).getByLabel(/Responsible Parties/),
  ).toHaveValue('SYN parent');
  await expect(answers.getByRole('img', { name: 'Signature, row 1' })).toBeVisible();
  await expect(answers.getByRole('radio', { name: /Conditionally Safe/ })).toBeChecked();
  await expectAccessible(page);
});

// 2026-11-06 (video 15 report): two cell changes in quick succession, before the page re-renders,
// both reach the answers. Each change used to rebuild the rows from the grid's input, so the
// second dropped the first and the form refused to send.
test('SAFE-C plan grid: two quick cell changes keep both values', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Instrument').selectOption('safe-c');
  await page
    .getByRole('group', { name: /2\. Synthetic danger influence two/ })
    .getByLabel('Yes')
    .check();
  const plan = page.getByRole('table', { name: 'Safety plan' });
  await expect(plan.getByRole('rowheader')).toHaveCount(1);
  // Both changes in one task, with no render in between (no waits).
  await plan.evaluate((table) => {
    const cells = Array.from(table.querySelectorAll('textarea'));
    const set = (el: HTMLTextAreaElement, v: string): void => {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    set(cells[0] as HTMLTextAreaElement, 'SYN action');
    set(cells[1] as HTMLTextAreaElement, 'SYN responsible party');
  });
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(plan.getByText('Please fill out this field.')).toHaveCount(0);
  await expect(plan.getByText('Please enter Responsible Parties')).toHaveCount(0);
});
