import { expect, test } from '@playwright/test';
import {
  ACA_CONTEXT,
  ACA_FORM,
  ADOPTION_WORKSHEET_FORM,
  ASSISTANCE_ROW,
  ASSISTANCE_VIEW,
  REDETERMINATION_FORM,
  REDETERMINATION_VIEW,
} from './fixtures-assistance';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** IV-E adoption and guardianship assistance (increment 171): zero WCAG 2.1 AA violations at desktop and 390 px. */

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/eligibility/assistance?program=*', (r) =>
    r.fulfill({ json: [ASSISTANCE_ROW] }),
  );
  await page.route(`**/api/v1/eligibility/assistance/${ASSISTANCE_ROW.id}`, (r) =>
    r.fulfill({ json: ASSISTANCE_VIEW }),
  );
  await page.route(`**/api/v1/eligibility/assistance/${REDETERMINATION_VIEW.id}`, (r) =>
    r.fulfill({ json: REDETERMINATION_VIEW }),
  );
  await page.route('**/api/v1/eligibility/assistance/aca-context?*', (r) => r.fulfill({ json: ACA_CONTEXT }));
  await page.route('**/api/v1/work/forms/ive.aca', (r) => r.fulfill({ json: ACA_FORM }));
  await page.route('**/api/v1/work/forms/ive.assistance-redetermination', (r) =>
    r.fulfill({ json: REDETERMINATION_FORM }),
  );
  await page.route('**/api/v1/work/forms/ive.adoption-worksheet', (r) =>
    r.fulfill({ json: ADOPTION_WORKSHEET_FORM }),
  );
});

test('the IV-E assistance lists: adoption applicability, adoption, guardianship', async ({ page }) => {
  await page.goto('/app/eligibility/assistance');
  await page.getByRole('tab', { name: 'Adoption', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Avery Testcase' })).toBeVisible();
  // Increment 183 (IVE-AA-2): search and the Agency, Jurisdiction, DOB and Subsidy Start Date columns.
  await expect(page.getByRole('columnheader', { name: 'Subsidy start date' })).toBeVisible();
  await page.getByLabel('Last name').fill('Nomatch');
  await expect(page.getByText('No determinations here.')).toBeVisible();
  await page.getByLabel('Last name').fill('testc');
  await expect(page.getByRole('link', { name: 'Avery Testcase' })).toBeVisible();
  await expectAccessible(page);
});

test('an adoption eligibility determination: ACA, components, worksheet and the signed send', async ({
  page,
}) => {
  await page.goto(`/app/eligibility/assistance/${ASSISTANCE_ROW.id}`);
  await expect(page.getByRole('heading', { name: /Applicable Child Assessment/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Eligibility details' })).toBeVisible();
  await expect(page.getByLabel('Date of Adoption Finalization')).toHaveValue(
    ASSISTANCE_VIEW.inherited.finalizedOn,
  );
  await expect(page.getByRole('button', { name: 'Send for approval' })).toBeVisible();
  // Increment 183: identifying information, Section B 4, Section C, case worker and resubmission.
  await expect(page.getByRole('heading', { name: 'Identifying information' })).toBeVisible();
  await expect(page.getByText('Robin Testadopt (P-SYN-9)')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Section B\. 4\. AFDC eligible/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Section C\. Title IV-E/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Resubmission of Request' })).toBeVisible();
  await expectAccessible(page);
});

test('the case worker sends the Applicable Child Assessment', async ({ page }) => {
  await page.goto(
    `/app/eligibility/assistance/new?program=adoption&case=${ASSISTANCE_ROW.caseId}&child=${ASSISTANCE_ROW.child.id}`,
  );
  await expect(
    page.getByRole('heading', { name: 'Applicable Child Assessment', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send to IV-E supervisor' })).toBeVisible();
  // Increment 183 (IVE-AA-6, AA-10): birth date, the FFY age table, caseworker name, required signature.
  await expect(page.getByText('Child Birth Date (auto)')).toBeVisible();
  await expect(page.getByText('SYN Case Worker')).toBeVisible();
  await expect(page.getByText(/TPR Granted on Court Ordered Date/).first()).toBeVisible();
  await expectAccessible(page);
});

test('an 18–21 redetermination: client information and the detail lists', async ({ page }) => {
  await page.goto(`/app/eligibility/assistance/${REDETERMINATION_VIEW.id}`);
  await expect(page.getByRole('heading', { name: 'Client information' })).toBeVisible();
  await expect(page.getByText('SYN Community College')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'SYN Employer' })).toBeVisible();
  await expectAccessible(page);
});
