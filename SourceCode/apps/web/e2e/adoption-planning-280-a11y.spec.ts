import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { ADOPTION_PLACED, ADOPTION_STEPPER, ADOPTION_STEPPER_RECOMMENDED } from './fixtures-adoption';
import { courtView } from './fixtures-court';
import { PERSONS } from './fixtures-cps-ir';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 280 (ADP1-12, ADP1-13, ADP1-30…ADP1-34, ADP2-32, ADP2-33, ADP3-22, ADP4-21, ADP4-33): the
 * adoption planning page. The stepper in the video's order, the TPR recommendation with its starred
 * items from the records and its validation messages, read-only after saving; the step-order guard;
 * the TPR stop with the unknown parent and the TPR placement alert (No goes to placement); the rail
 * from real data. Zero WCAG 2.2 AA violations. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const PAGE = `/app/casework/cases/${CASE_ID}/adoption/${ADOPTION_PLACED.id}`;
const REASONS = [
  { key: 'abandoned-infant', label: 'Abandoned infant' },
  { key: 'neglect', label: 'Neglect' },
];

async function adoptionApi(page: Page, view: unknown = ADOPTION_STEPPER) {
  const calls: { path: string; body: unknown }[] = [];
  await mockApi(page);
  await page.route('**/api/v1/config/code-tables/tpr-recommendation-reason/values', (route) =>
    route.fulfill({ json: REASONS }),
  );
  await page.route(`**/api/v1/casework/adoptions/${ADOPTION_PLACED.id}/stepper`, (route) =>
    route.fulfill({ json: view }),
  );
  await page.route(`**/api/v1/casework/adoptions/${ADOPTION_PLACED.id}/tpr-recommendation`, (route) => {
    calls.push({ path: 'tpr', body: route.request().postDataJSON() });
    return route.fulfill({
      status: 422,
      json: {
        code: 'VALIDATION_FAILED',
        message: 'Please update Court order of TPR for parents',
        details: [
          {
            field: 'tpr-order',
            code: 'NOT_MET',
            message: 'Please update Court order of TPR for parents',
          },
          {
            field: 'tpr-petition',
            code: 'NOT_MET',
            message: 'Please update Petition for TPR sent to court',
          },
          {
            field: 'recommendationReason',
            code: 'REQUIRED',
            message: 'Please enter Reason for Recommendation',
          },
        ],
        correlationId: 'synthetic-422',
      },
    });
  });
  return calls;
}

/** Tablets and phones fold the rail behind a button. */
async function showRail(page: Page) {
  const toggle = page.getByRole('button', { name: 'Show adoption at a glance' });
  if (await toggle.isVisible()) await toggle.click();
}

test('the stepper in the video order; the TPR recommendation refused with its messages (ADP1-13, ADP1-30)', async ({
  page,
}) => {
  const calls = await adoptionApi(page);
  await page.goto(`${PAGE}/tpr-recommendation`);
  await expect(
    page.getByRole('heading', { name: 'Adoption planning · Avery Testcase', level: 1 }),
  ).toBeVisible();
  const steps = page.getByRole('tablist', { name: 'Adoption planning steps' });
  await expect(steps.getByRole('tab')).toHaveText([
    /TPR recommendation/,
    /Legal custody/,
    /Termination of parental rights/,
    /Adoption planning/,
    /Adoption subsidy/,
    /Break the link/,
  ]);
  await expect(page.getByRole('heading', { name: 'TPR recommendation', level: 2 })).toBeVisible();
  // The starred items come from the records: read-only.
  const order = page.getByRole('checkbox', { name: /Court order of TPR for parents/ });
  await expect(order).toBeDisabled();
  await expect(order).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Court hearing occurs/ })).toBeChecked();
  await expect(page.getByRole('link', { name: 'Open the Court tab' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Information for either parent is unknown' }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#tpr-m-tpr-petition')).toHaveText(
    'Please update Petition for TPR sent to court',
  );
  await expect(page.locator('#tpr-m-reason')).toHaveText('Please enter Reason for Recommendation');
  expect(calls[0]?.body).toMatchObject({ answers: { parentUnknown: true, recommendationReason: null } });
  // The rail: the steps, the pending approval, the parent, the placement and the agency's settings.
  await showRail(page);
  await expect(page.getByText('Waiting for: TPR recommendation').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adoption disclosure' })).toBeVisible();
  await expect(page.getByText('SYN Foster Home Birch')).toBeVisible();
  await expect(page.getByText('ICPC approval of an interstate adoptive placement')).toBeVisible();
  await expectAccessible(page);
});

test('a stop waiting for the TPR recommendation says so (step-order guard)', async ({ page }) => {
  await adoptionApi(page);
  await page.goto(`${PAGE}/adoption-planning`);
  await expect(page.getByRole('heading', { name: 'Adoption planning', level: 2, exact: true })).toBeVisible();
  await expect(page.getByText('Complete the tpr recommendation first.')).toBeVisible();
  await page.getByRole('button', { name: 'Go to the TPR recommendation' }).click();
  await expect(page).toHaveURL(/\/tpr-recommendation$/);
  await expectAccessible(page);
});

test('once saved the recommendation is read-only; stops re-open from the stepper (ADP2-32, ADP4-21)', async ({
  page,
}) => {
  await adoptionApi(page, ADOPTION_STEPPER_RECOMMENDED);
  await page.goto(`${PAGE}/tpr-recommendation`);
  await expect(page.getByText(/Recommended by SYN Worker Lee/)).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: 'Information for either parent is unknown' }),
  ).toBeChecked();
  await expect(
    page.getByRole('checkbox', { name: 'Information for either parent is unknown' }),
  ).toBeDisabled();
  await expect(page.getByLabel('Reason for recommendation (required)')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await page.getByRole('tab', { name: /Legal custody/ }).click();
  await expect(page).toHaveURL(/\/legal-custody$/);
  await expect(page.getByRole('heading', { name: 'Legal Custody', level: 3 })).toBeVisible();
  await expectAccessible(page);
});

test('TPR stop: the unknown parent, then the TPR placement alert; No goes to placement (ADP1-32…34)', async ({
  page,
}) => {
  await adoptionApi(page, ADOPTION_STEPPER_RECOMMENDED);
  const unknown = { id: '0199c000-0000-7000-8000-0000000000u1', name: 'Unknown parent' };
  const base = courtView(CASE_ID, true);
  await page.route(`**/api/v1/court/cases/${CASE_ID}`, (route) =>
    route.fulfill({ json: { ...base, parents: [...base.parents, unknown] } }),
  );
  const posted: string[] = [];
  await page.route(`**/api/v1/casework/adoptions/${ADOPTION_PLACED.id}/unknown-parent`, (route) => {
    posted.push('unknown');
    return route.fulfill({ status: 201, json: { id: ADOPTION_PLACED.id, personId: unknown.id } });
  });
  await page.route(`**/api/v1/court/cases/${CASE_ID}/parental-rights`, (route) =>
    route.fulfill({ status: 201, json: { id: 'r9' } }),
  );
  await page.goto(`${PAGE}/termination-of-parental-rights`);
  await expect(page.getByRole('heading', { name: 'Termination of parental rights', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: 'Add the unknown parent' }).click();
  expect(posted).toEqual(['unknown']);
  await expect(page.getByText(/Unknown parent added to the case/)).toBeVisible();
  await expectAccessible(page);
  // Record the unknown parent's TPR (the child is chosen already).
  await expect(page.getByLabel('Child (required)')).toHaveValue(PERSONS.child.id);
  await page.getByLabel('Parent (required)').selectOption({ label: 'Unknown parent' });
  await page.locator('#pr-pet').fill('2026-10-01');
  await page.locator('#pr-status').selectOption('terminated');
  await page.getByRole('button', { name: 'Record parental rights' }).click();
  const alert = page.getByRole('dialog', { name: 'TPR placement alert' });
  await expect(alert).toBeVisible();
  await expect(alert.getByText('Is the child in a pre-adoptive home?')).toBeVisible();
  await expectAccessible(page);
  await alert.getByRole('button', { name: 'No' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/casework/cases/${CASE_ID}\\?tab=removal`));
});

test('the case Adoption tab opens the adoption planning page', async ({ page }) => {
  await adoptionApi(page);
  await page.goto(`/app/casework/cases/${CASE_ID}?tab=adoption`);
  await page.getByRole('link', { name: 'Open adoption planning' }).click();
  await expect(page).toHaveURL(/\/adoption\/[^/]+\/tpr-recommendation$/);
  await expect(
    page.getByRole('heading', { name: 'Adoption planning · Avery Testcase', level: 1 }),
  ).toBeVisible();
});
