import { expect, type Page, test } from '@playwright/test';
import { REPORT_DRAFT } from './fixtures-cps-ir';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Address lookup (client request 2026-11): type part of an address, choose a suggestion, and the
 * address fields fill in; a single address box takes the whole address on one line. The API (and
 * here its mock) holds the provider; with the lookup off, no search box shows. Synthetic addresses.
 */
const SUGGESTION = {
  label: '123 Main Street, Synville, MN 55101, United States of America',
  line1: '123 Main Street',
  city: 'Synville',
  // The mock agency's County list holds "SYN County": the name is matched without "County".
  county: 'SYN',
  state: 'MN',
  postalCode: '55101',
};

async function lookup(page: Page, enabled: boolean): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/platform/address-lookup*', (route) => {
    const text = new URL(route.request().url()).searchParams.get('text') ?? '';
    return route.fulfill({
      json: { enabled, suggestions: enabled && text.length >= 3 ? [SUGGESTION] : [] },
    });
  });
}

test('reporter: choosing a suggestion fills the address fields, by keyboard', async ({ page }) => {
  await lookup(page, true);
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=received`);
  await page.getByText("Reporter's address").click();
  const search = page.getByRole('combobox', { name: 'Search for an address' });
  await search.fill('123 Mai');
  await expect(page.getByRole('option', { name: /123 Main Street, Synville/ })).toBeVisible();
  await expectAccessible(page);
  await search.press('ArrowDown');
  await expect(search).toHaveAttribute('aria-activedescendant', /opt-0$/);
  await search.press('Enter');
  await expect(page.getByLabel('Address line 1')).toHaveValue('123 Main Street');
  await expect(page.getByLabel('City')).toHaveValue('Synville');
  await expect(page.getByLabel('State')).toHaveValue('MN');
  await expect(page.getByLabel('County')).toHaveValue('SYN County');
  await expect(page.getByLabel('ZIP code')).toHaveValue('55101');
  await expect(page.getByRole('status').filter({ hasText: 'Address filled in' })).toBeVisible();
  // The fields stay editable.
  await page.getByLabel('Address line 1').fill('123 Main Street Apt 2');
  await expect(page.getByLabel('Address line 1')).toHaveValue('123 Main Street Apt 2');
});

test('incident: a single address box takes the chosen address on one line', async ({ page }) => {
  await lookup(page, true);
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=happened`);
  await page.getByRole('combobox', { name: 'Search for an address' }).fill('123 Main');
  await page.getByRole('option', { name: /123 Main Street/ }).click();
  await expect(page.getByLabel('Incident address', { exact: true })).toHaveValue(
    '123 Main Street, Synville, MN 55101',
  );
  await expectAccessible(page);
});

test('with the lookup switched off, no search box shows and the fields work as before', async ({ page }) => {
  await lookup(page, false);
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=happened`);
  await expect(page.getByLabel('Incident address', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: /Search for/ })).toHaveCount(0);
});
