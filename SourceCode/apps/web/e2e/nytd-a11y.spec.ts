import { expect, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSON_PROFILE } from './fixtures-person';
import { NYTD_PERSON_RECORDS, NYTD_RUN } from './fixtures-nytd';
import { mockApi } from './mock-api';

/** NYTD (increment 159; 45 CFR 1356.80–1356.86): zero WCAG 2.1 AA violations. Synthetic data. */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('NYTD: generate a file for a report period; the files with their youth and compliance', async ({
  page,
}) => {
  await page.goto('/app/reporting/nytd');
  await expect(page.getByRole('heading', { level: 1, name: 'NYTD' })).toBeVisible();
  await expect(page.getByLabel('Report period', { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '2 (served 1, baseline 1, follow-up 0)' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Does not meet the standards yet' })).toBeVisible();
  await expectAccessible(page);
});

test('an NYTD file shows participation, errors by element and the youth to correct', async ({ page }) => {
  await page.goto(`/app/reporting/nytd/${NYTD_RUN.id}`);
  await expect(page.getByRole('heading', { name: 'Outcomes participation' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '100% (standard 80%)' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '18. Educational level (1356.83(g)(18))' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Over the standard' })).toBeVisible();
  // Elements that apply to no record this period are left out of the grid.
  await expect(page.getByRole('cell', { name: /Social Security/ })).toHaveCount(0);
  await expect(page.getByText(/Missing · element 18: Educational level/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the person' })).toHaveAttribute(
    'href',
    `/app/persons/${PERSON_PROFILE.id}`,
  );
  await expect(page.getByRole('button', { name: 'Send for approval' })).toBeVisible();
  await expectAccessible(page);
});

test('an NYTD file downloads as XML and says how many records still have errors', async ({ page }) => {
  await page.goto(`/app/reporting/nytd/${NYTD_RUN.id}`);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download the XML file' }).click();
  expect((await download).suggestedFilename()).toBe('NYTD_27_202609.xml');
  await expect(page.getByText('NYTD_27_202609.xml downloaded; 1 record(s) still have errors.')).toBeVisible();
  await expectAccessible(page);
});

test('the person NYTD tab lists independent living services and adds one', async ({ page }) => {
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/records`, (route) =>
    route.fulfill({ json: NYTD_PERSON_RECORDS }),
  );
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await page.getByRole('tab', { name: 'NYTD' }).click();
  await expect(page.getByRole('heading', { name: 'NYTD survey' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Independent living services' })).toBeVisible();
  await page.getByRole('button', { name: 'Add independent living services' }).click();
  await expect(page.getByRole('combobox', { name: /Service category/ })).toBeVisible();
  await expectAccessible(page);
});
