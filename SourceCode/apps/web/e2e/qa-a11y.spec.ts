import { expect, test } from '@playwright/test';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { QA_CYCLE, QA_REVIEW, QA_REVIEW_SUBMITTED } from './fixtures-qa';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** QA case review (increments 52, 163): zero WCAG 2.1 AA violations at desktop and 390 px. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('QA workspace: my reviews, the cycles and a new cycle with a period under review', async ({ page }) => {
  await page.goto('/app/reporting/qa');
  await expect(page.getByRole('link', { name: 'SYN Q4 in-home review' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '1 of 3' })).toBeVisible();
  // Increment 163: the reviews assigned to me.
  await expect(page.getByRole('link', { name: 'SVC-26-00103' })).toBeVisible();
  const form = page.getByRole('group', { name: 'New review cycle' });
  await expect(form.getByLabel('Period under review from')).toBeVisible();
  await expect(form.getByLabel('Program area')).toBeVisible();
  // Q52-1 (increment 63): grouping the sample turns the size into cases per group.
  await form.getByLabel('Groups').selectOption('team');
  await expect(form.getByLabel('Cases per group')).toBeVisible();
  await expectAccessible(page);
});

test('a cycle in review: assignment, review status and the results table', async ({ page }) => {
  await page.goto(`/app/reporting/qa/${QA_CYCLE.id}`);
  await expect(page.getByText('482915')).toBeVisible();
  await expect(page.getByText(/Reviewer: SYN QA Reviewer/)).toBeVisible();
  // Q52-2 (increment 63): the reviewer opens the sampled cases while the cycle is open.
  await expect(page.getByRole('link', { name: 'Open the case SVC-26-00103' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the review of SVC-26-00104' })).toBeVisible();
  await page.getByLabel('Reviewer for SVC-26-00104').selectOption({ label: 'SYN QA Reviewer' });
  await expect(page.getByRole('button', { name: 'Assign SVC-26-00104' })).toBeEnabled();
  await expect(page.getByRole('region', { name: 'Outcome ratings' })).toBeVisible();
  await expect(page.getByRole('cell', { name: /Item 5\./ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close the cycle' })).toBeDisabled();
  await expectAccessible(page);
});

test('the reviewer completes the instrument: a not-applicable item, the rationale, draft and submit', async ({
  page,
}) => {
  await page.goto(`/app/reporting/qa/reviews/${QA_REVIEW.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('QA review · SVC-26-00103');
  await expect(page.getByText(/Not applicable\. Applies only to a child in foster care/)).toBeVisible();
  // An area needing improvement asks why.
  await expect(page.getByLabel('Why item 5 needs improvement')).toBeVisible();
  await expect(page.getByLabel('Overall outcome')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save as draft' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeVisible();
  await expectAccessible(page);
});

test('the QA supervisor sees the outcome ratings and approves or returns', async ({ page }) => {
  await page.goto(`/app/reporting/qa/reviews/${QA_REVIEW_SUBMITTED.id}`);
  await expect(page.getByRole('region', { name: 'Outcome ratings of this review' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Not achieved' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve the review' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Return to the reviewer' })).toBeDisabled();
  await page.getByLabel('Note to the reviewer').fill('SYN: say when the goal was set.');
  await expect(page.getByRole('button', { name: 'Return to the reviewer' })).toBeEnabled();
  await expectAccessible(page);
});

test("the case's worker sees the approved QA review on the History tab", async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'QA reviews' })).toBeVisible();
  await expect(page.getByText('SYN: the goal was set four months late.')).toBeVisible();
  await expect(page.getByText(/Corrective action:/)).toBeVisible();
  await expectAccessible(page);
});
