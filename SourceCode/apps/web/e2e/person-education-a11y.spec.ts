import { expect, test } from '@playwright/test';
import { PERSON_PROFILE } from './fixtures-person';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 155 (CJAMS person Education tab; video 1 f0094–f0106, video 3 f0086–f0093): the school
 * cards, the Education Details form with the directory school filling the address, the required
 * fields, no future dates, the BID, attendance and alert grids, the quarterly report cards and the
 * Accomplishments and Academic Test Info panels. Zero WCAG 2.1 AA violations, desktop and 390 px.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await page.getByRole('tab', { name: 'Education' }).click();
});

test('the school cards and the Accomplishments and Academic Test Info panels', async ({ page }) => {
  const card = page.getByRole('listitem').filter({ hasText: 'SYN Maple Elementary School' });
  await expect(card.getByRole('heading', { name: 'SYN Maple Elementary School' })).toBeVisible();
  await expect(card.getByText('Grade 3')).toBeVisible();
  await expect(card.getByText('--NA--')).toBeVisible();
  await expect(card.getByRole('button', { name: /Edit/ })).toBeVisible();
  await expect(card.getByRole('button', { name: /Delete/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add new education info' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Accomplishments' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Academic test info' })).toBeVisible();
  await expectAccessible(page);
});

test('a new record: required fields, directory school fills the address, grids wait for the save', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Add new education info' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const missing = page.getByRole('alert').filter({ hasText: 'Answer the required questions' });
  for (const label of [
    'School name',
    'Enrollment date',
    'Attendance start date',
    'Highest grade completed',
    'Current grade',
    'School enrollment type',
    'Special education?',
  ])
    await expect(missing.getByText(label, { exact: true })).toBeVisible();
  // Future dates are not offered (video 1 f0096).
  await expect(page.getByLabel(/Enrollment date/)).toHaveAttribute('max', /^\d{4}-\d{2}-\d{2}$/);
  await page.getByLabel(/School name/).fill('SYN Maple Elementary School');
  await expect(page.getByLabel('Main office number')).toHaveValue('(555) 010-0101');
  await expect(page.getByLabel('Address line 1')).toHaveValue('101 Synthetic Avenue');
  await expect(page.getByLabel('Zip code')).toHaveValue('55401');
  // Increment 248 (B8): ADD stays enabled and explains why the row cannot be added yet.
  await page.getByRole('button', { name: /Add an education alert/ }).click();
  await expect(page.getByRole('alert').filter({ hasText: /create an education alert$/ })).toHaveText(
    'Please save the education details to create an education alert',
  );
  await expect(
    page.getByText('Please save the education details before adding the documents.'),
  ).toBeVisible();
  await expectAccessible(page);
});

test('a saved record: BID, attendance and alert rows, the report cards, Update', async ({ page }) => {
  await page
    .getByRole('listitem')
    .filter({ hasText: 'SYN Maple Elementary School' })
    .getByRole('button', { name: /Edit/ })
    .click();
  await expect(page.getByLabel(/School name/)).toHaveValue('SYN Maple Elementary School');
  await expect(page.getByRole('radio', { name: 'No' })).toBeChecked();
  await expect(page.getByRole('row', { name: /Remain in the school of origin/ })).toContainText('SYN Worker');
  await expect(
    page.getByRole('table', { name: 'Attendance information' }).getByRole('row').nth(1),
  ).toContainText('SYN Worker');
  await expect(page.getByRole('row', { name: /Attendance concern/ })).toBeVisible();
  await page.getByRole('button', { name: /Add a best interest determination/ }).click();
  await expect(page.getByLabel(/Placement date/)).toBeVisible();
  await expect(page.getByText('1st Quarter Report Card').first()).toBeVisible();
  await expect(page.getByText('4th Quarter Report Card').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Update' })).toBeVisible();
  await expectAccessible(page);
  await page.getByText('1st Quarter Report Card').first().click();
  await expect(page.getByRole('button', { name: 'Upload a document' })).toBeVisible();
  await expectAccessible(page);
});
