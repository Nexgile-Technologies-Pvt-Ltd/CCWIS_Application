import { expect, test } from '@playwright/test';
import { AFCARS_RUN } from './fixtures-afcars';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** AFCARS (increment 31): zero WCAG 2.1 AA violations at desktop and 390 px. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('AFCARS: generate a file for a report period; the files with their data quality', async ({ page }) => {
  await page.goto('/app/reporting/afcars');
  await expect(page.getByLabel('Report period', { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Over the threshold for some elements' })).toBeVisible();
  // Q55-1 (increment 66): removals still on a retired reason, for the data lead.
  await expect(page.getByRole('cell', { name: 'prenatal-exposure' })).toBeVisible();
  await expectAccessible(page);
});

test('an AFCARS file shows data quality by element, the records to correct and the gaps', async ({
  page,
}) => {
  await page.goto(`/app/reporting/afcars/${AFCARS_RUN.id}`);
  await expect(page.getByRole('heading', { name: 'Data quality by element' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Over threshold' })).toBeVisible();
  await expect(page.getByText(/Missing · b\.2: Sex is not recorded\./)).toBeVisible();
  await expect(page.getByText(/Health assessment/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send for approval' })).toBeVisible();
  await expectAccessible(page);
});

test('an AFCARS file downloads in the ACF XML format and lists the values federal validation will reject', async ({
  page,
}) => {
  await page.goto(`/app/reporting/afcars/${AFCARS_RUN.id}`);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download the XML file' }).click();
  expect((await download).suggestedFilename()).toBe('AFCARS_OOH_27_202609.xml');
  await expect(page.getByText('Record SYN0000000000000001: E46_support_assistance')).toBeVisible();
  await expectAccessible(page);
});
