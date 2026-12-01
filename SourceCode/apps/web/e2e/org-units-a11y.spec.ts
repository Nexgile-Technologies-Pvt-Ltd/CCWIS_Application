import { expect, test } from '@playwright/test';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** Increment 111: organisation units (state, region, county, team) and each user's team. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test("organisation units: the tree, the levels below a county, and each user's team (increment 111)", async ({
  page,
}) => {
  await page.goto('/app/admin');
  await page.getByRole('link', { name: 'Organisation units' }).click();
  await expect(page.getByRole('heading', { name: 'Organisation units', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rename SYN CPS Team 1' })).toBeVisible();
  await page.getByLabel('Belongs to').selectOption({ label: 'SYN State › SYN Central Region › Demo County' });
  await expect(page.getByLabel(/^Level/).locator('option')).toHaveText([
    'Choose a level…',
    'Office',
    'Team (unit)',
  ]);
  await expect(page.getByLabel('Team for SYN Case Worker')).toHaveValue(/.+/);
  // Increment 133: the agency's levels, editable, with the area level and the case level marked.
  await expect(page.getByRole('heading', { name: 'Levels' })).toBeVisible();
  await expect(page.getByLabel('Name of level 3')).toHaveValue('County');
  await expect(page.getByRole('radio', { name: 'Area level: County' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Cases belong to Team (unit)' })).toBeChecked();
  await expectAccessible(page);
});

test('staff work phone: shown, checked, saved with the version (increment 222)', async ({ page }) => {
  const saved: { body: unknown; ifMatch?: string }[] = [];
  await page.route('**/api/v1/users/*/phone', (route) => {
    saved.push({ body: route.request().postDataJSON(), ifMatch: route.request().headers()['if-match'] });
    return route.fulfill({ json: { id: 'syn-user-0001', version: 4 } });
  });
  await page.goto('/app/admin/org-units');
  await expect(page.getByRole('columnheader', { name: 'Work phone' })).toBeVisible();
  const row = page.getByRole('row', { name: /SYN Case Worker/ });
  await expect(row).toContainText('555-555-0105 ext. 12');
  await expect(page.getByRole('row', { name: /SYN Case Supervisor/ })).toContainText('Not set');
  await page.getByRole('button', { name: 'Edit phone for SYN Case Worker' }).click();
  const phone = page.getByLabel('Work phone for SYN Case Worker');
  await expect(phone).toHaveValue('555-555-0105');
  await phone.fill('call the desk');
  await page.getByRole('button', { name: 'Save phone for SYN Case Worker' }).click();
  await expect(page.getByText('Enter a phone number, e.g. 555-555-0101.')).toBeVisible();
  await expect(phone).toHaveAttribute('aria-invalid', 'true');
  await expectAccessible(page);
  expect(saved).toHaveLength(0);
  await phone.fill('555-555-0110');
  await page.getByRole('button', { name: 'Save phone for SYN Case Worker' }).click();
  await expect(page.getByText("SYN Case Worker's work phone is saved.")).toBeVisible();
  expect(saved).toEqual([{ body: { phone: '555-555-0110', phoneExtension: '12' }, ifMatch: '3' }]);
  await expectAccessible(page);
});
