import { expect, test } from '@playwright/test';
import { IVE_EXTENDED_VIEW, IVE_REDETERMINATION_FORM, IVE_REVIEW_VIEW, IVE_ROW } from './fixtures-ive';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** Title IV-E screens (increment 13; CJAMS steps increment 170): zero WCAG 2.1 AA violations at desktop and 390 px. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  // Increment 170: the redetermination worksheet and a determination waiting for the supervisor.
  await page.route('**/api/v1/work/forms/ive.redetermination', (r) =>
    r.fulfill({ json: IVE_REDETERMINATION_FORM }),
  );
  await page.route(`**/api/v1/eligibility/determinations/${IVE_REVIEW_VIEW.id}`, (r) =>
    r.fulfill({ json: IVE_REVIEW_VIEW }),
  );
});

test('the specialist sees the determinations assigned to them', async ({ page }) => {
  await page.goto('/app/eligibility');
  await expect(page.getByRole('link', { name: 'Avery Testcase' })).toBeVisible();
  await expectAccessible(page);
});

test('a determination shows the periods, inherited steps, components, worksheet and the signed send', async ({
  page,
}) => {
  await page.goto(`/app/eligibility/determinations/${IVE_ROW.id}`);
  await expect(page.getByRole('heading', { name: 'Review periods' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Step 1 · Legal (from the case and court)' })).toBeVisible();
  await expect(page.getByText('SYN Judge')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Eligibility details' })).toBeVisible();
  await expect(page.getByText('The subject of the CTW finding is a specified relative')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Eligibility worksheet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add a specified relative' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fill from the case' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'IV-E Specialist signature drawing area' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
  await expectAccessible(page);
});

test('extended foster care to 21: the redetermination asks for the condition the youth meets (increment 78)', async ({
  page,
}) => {
  await page.goto(`/app/eligibility/determinations/${IVE_EXTENDED_VIEW.id}`);
  await expect(page.getByRole('heading', { name: 'Redetermination worksheet' })).toBeVisible();
  await expect(page.getByText('Age 19: extended foster care to 21')).toBeVisible();
  await expect(page.getByLabel('Extended foster care condition the youth meets (to 21)')).toBeVisible();
  await expectAccessible(page);
  // Increment 191 (IVE-FC-79): not asked while the youth is under 18 for the whole period.
  await page.route(`**/api/v1/eligibility/determinations/${IVE_EXTENDED_VIEW.id}`, (r) =>
    r.fulfill({ json: { ...IVE_EXTENDED_VIEW, child: IVE_ROW.child } }),
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Redetermination worksheet' })).toBeVisible();
  await expect(page.getByLabel('Extended foster care condition the youth meets (to 21)')).toHaveCount(0);
});

test('the IV-E supervisor reads the narrative and signature, then signs and approves (increment 170)', async ({
  page,
}) => {
  await page.goto(`/app/eligibility/determinations/${IVE_REVIEW_VIEW.id}`);
  await expect(page.getByRole('heading', { name: 'IV-E supervisor review' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'IV-E Specialist signature', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
  await expectAccessible(page);
});
