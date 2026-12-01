import { expect, test } from '@playwright/test';
import { PERSON_PROFILE } from './fixtures-person';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';
import { openSection } from './sections';

/**
 * Increment 248 (part B, B3 and B8): the person profile labels and the Education Details wording.
 * The card "+Add New Education Info", the ADD guards before the first save, the attendance and BID
 * grid columns, "Best Interest Determination Meeting Date", the attendance legend, the 1st–4th
 * Quarter Report Card and the toast "Education Details Saved Successfully". Synthetic data only.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

const openEducation = async (page: import('@playwright/test').Page) => {
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await page.getByRole('tab', { name: 'Education' }).click();
};

test('B3: the profile labels', async ({ page }) => {
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await expect(page.getByText('Is a US citizen?', { exact: true })).toBeVisible();
  await expect(page.getByText('ICWA Status Inquiry', { exact: true })).toBeVisible();
  await expect(page.getByText('Is child ICWA under definition', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Change the profile' }).click();
  // Unified pass (U-EXPAND): supplementary sections start closed once their required answers are
  // given; open them as a user would.
  await openSection(page, 'Citizenship');
  await openSection(page, 'Adoption, guardianship and ICWA');
  await expect(page.getByRole('group', { name: 'Is a US citizen?' })).toBeVisible();
  await expect(page.getByLabel('Primary citizenship', { exact: true })).toBeVisible();
  await expect(page.getByLabel(/^ICWA Status Inquiry/)).toBeVisible();
  await expect(page.getByLabel(/^Has the child ever been legally adopted\?/)).toBeVisible();
  await expect(page.getByLabel(/^Is child ICWA under definition/)).toBeVisible();
  await expectAccessible(page);
});

test('B8: a new record explains the BID and alert ADD before the first save', async ({ page }) => {
  await openEducation(page);
  await page.getByRole('button', { name: 'Add new education info' }).click();
  const addBid = page.getByRole('button', { name: /Add a best interest determination/ });
  await expect(addBid).toBeEnabled();
  await addBid.click();
  await expect(page.getByRole('alert').filter({ hasText: /Best Interest Determination$/ })).toHaveText(
    'Please Save the Education Details before Adding the Best Interest Determination',
  );
  await expect(page.getByLabel(/Placement date/)).toHaveCount(0);
  // CW-ASMT-004: the save the message asks for sits right under it.
  await expect(page.getByRole('button', { name: 'Save the education details' })).toHaveCount(1);
  await page.getByRole('button', { name: /Add an education alert/ }).click();
  await expect(page.getByRole('alert').filter({ hasText: /education alert$/ })).toHaveText(
    'Please save the education details to create an education alert',
  );
  await expect(page.getByRole('group', { name: 'Attendance Received / Verified / Excused' })).toBeVisible();
  await expectAccessible(page);
});

test('B8: the saved record grids, meeting date, report cards and the toast', async ({ page }) => {
  let saved = false;
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/sections/education/e1`, async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    saved = true;
    return route.fulfill({ json: { id: 'e1', version: 2 } });
  });
  await openEducation(page);
  await page
    .getByRole('listitem')
    .filter({ hasText: 'SYN Maple Elementary School' })
    .getByRole('button', { name: /Edit/ })
    .click();
  const attendance = page.getByRole('table', { name: 'Attendance information' });
  await expect(attendance.getByRole('columnheader')).toHaveText([
    'ATTENDANCE START DATE',
    'ATTENDANCE END DATE',
    'SCHOOL EXIT REASON',
    'UPDATED BY',
    'UPDATED ON',
  ]);
  const bid = page.getByRole('table', { name: 'Best interest determinations' });
  await expect(bid.getByRole('columnheader')).toHaveText([
    'PLACEMENT DATE',
    'PLACEMENT INFO',
    'BEST INTEREST DETERMINATION',
    'DATE OF BID MEETING',
    'UPDATED BY',
    'Actions',
  ]);
  await expect(bid.getByRole('row', { name: /Remain in the school of origin/ })).toContainText('SYN Worker');
  await page.getByRole('button', { name: /Add a best interest determination/ }).click();
  await expect(page.getByLabel('Best Interest Determination Meeting Date')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  for (const q of ['1st', '2nd', '3rd', '4th'])
    await expect(page.getByText(`${q} Quarter Report Card`).first()).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Update' }).click();
  await expect(page.getByText('Education Details Saved Successfully')).toBeVisible();
  expect(saved).toBe(true);
  await expectAccessible(page);
});
