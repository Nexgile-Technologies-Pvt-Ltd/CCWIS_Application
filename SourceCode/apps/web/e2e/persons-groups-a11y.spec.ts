import { expect, test } from '@playwright/test';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { CASE, REPORT_DRAFT } from './fixtures-cps-ir';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 143 (CJAMS video 1 f0022, f0082; video 3 f0028, f0066–f0071): Persons Involved and
 * Persons grouped Active In Household / Active Others / Inactive / Collateral with counts, Person
 * Role on the intake, and Add Program Assignment with the filtered Program Sub Area and End Date.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('intake Persons Involved: everyone is Inactive until a case gives them a program assignment', async ({
  page,
}) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=people`);
  const groups = page.getByRole('tablist', { name: 'Persons involved' });
  await expect(groups.getByRole('tab', { name: 'Active in household 0' })).toBeVisible();
  await expect(groups.getByRole('tab', { name: 'Active others 0' })).toBeVisible();
  await expect(groups.getByRole('tab', { name: 'Collateral 0' })).toBeVisible();
  await expect(groups.getByRole('tab', { name: 'Inactive 2' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel(/^Person role of /).first()).toBeVisible();
  await expectAccessible(page);
  await groups.getByRole('tab', { name: 'Quick person history' }).click();
  await expect(page.locator('#intake-persons-panel').getByText('SYN Quickcard')).toBeVisible();
  await expectAccessible(page);
});

test('intake ADD NEW opens the whole person profile with the search criteria (increment 149)', async ({
  page,
}) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=people`);
  const finder = page.getByRole('search', { name: 'Find a person' });
  await finder.getByLabel('Given name').fill('SYN Nova');
  await finder.getByLabel(/Family name/).fill('Newperson');
  await finder.getByLabel('Date of birth').fill('2019-02-02');
  await finder.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('button', { name: 'Create new person' }).click();
  const add = page.locator('section', { has: page.getByRole('heading', { name: 'Add person involved' }) });
  await expect(add.getByRole('group', { name: /Person role/ })).toBeVisible();
  await expect(add.getByLabel(/^First name/)).toHaveValue('SYN Nova');
  await expect(add.getByLabel(/^Last name/)).toHaveValue('Newperson');
  await expect(add.getByLabel('Middle name')).toBeVisible();
  // A child of 7: the adoption question is required; the date of birth is not yet (add mode).
  await expect(add.getByLabel(/^Has the child ever been legally adopted\?.*\(required\)/)).toBeVisible();
  await expect(add.getByLabel(/^Date of birth.*\(required\)/)).toHaveCount(0);
  await expect(add.getByRole('group', { name: /Danger to worker\?.*\(required\)/ })).toBeVisible();
  await expectAccessible(page);
});

test('service case Persons and Add Program Assignment (sub area by area, end date)', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  const groups = page.getByRole('tablist', { name: 'Persons' });
  // The mocks give the child an open assignment; the parent has none.
  await expect(groups.getByRole('tab', { name: 'Active in household 1' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(groups.getByRole('tab', { name: 'Inactive 1' })).toBeVisible();
  // Increment 234: Add Program Assignment is the ADD ASSIGNMENT pop-up. The parent has no open
  // assignment, so Next goes straight to the form.
  await page
    .locator('section', { has: page.getByRole('heading', { name: 'Program assignments' }) })
    .getByRole('button', { name: 'Add assignment', exact: true })
    .click();
  const add = page.getByRole('dialog', { name: 'Add assignment' });
  await add.getByLabel(/^Person/).selectOption({ label: 'Jordan Testcase' });
  await add.getByRole('button', { name: 'Next' }).click();
  await add.getByLabel(/^Program Area/).selectOption('in-home-services');
  const sub = add.getByLabel(/^Program Sub Area/);
  await expect(sub.getByRole('option', { name: 'Consolidated services' })).toBeEnabled();
  await expect(sub.getByRole('option', { name: 'Kinship navigator' })).toBeDisabled();
  await expect(add.getByLabel('End Date')).toBeVisible();
  await expectAccessible(page);
  await add.getByRole('button', { name: 'Previous' }).click();
  await add.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await groups.getByRole('tab', { name: 'Inactive 1' }).click();
  await expectAccessible(page);
});

test('CPS case Persons on the Household tab', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Household', exact: true }).click();
  const groups = page.getByRole('tablist', { name: 'Persons' });
  await expect(groups.getByRole('tab', { name: 'Active in household 1' })).toBeVisible();
  await expect(groups.getByRole('tab', { name: 'Inactive 1' })).toBeVisible();
  await expectAccessible(page);
});
