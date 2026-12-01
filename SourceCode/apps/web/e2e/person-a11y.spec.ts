import { expect, test } from '@playwright/test';
import { PERSON_PROFILE } from './fixtures-person';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';
import { openSection } from './sections';

/** Person profile (increment 10): zero WCAG 2.1 AA violations at desktop and 390 px. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Avery( SYN Middle)? Testcase/);
});

test('overview: the CJAMS profile, other names and masked identifiers (increment 149)', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Avery SYN Middle Testcase');
  await expect(page.getByText('•••• 2345').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Show the number/ })).toBeVisible();
  const profile = page.locator('section', {
    has: page.getByRole('heading', { name: 'Profile', exact: true }),
  });
  await expect(profile.getByText('Judiciary case search')).toBeVisible();
  await expect(profile.getByText(/Danger to worker\? Unknown \(SYN not met yet\)/)).toBeVisible();
  await expect(profile.getByText(/Eyes: Brown \(recorded earlier\)/)).toBeVisible();
  await expectAccessible(page);
});

test('the profile form: required by age, federal highlight, US citizen, SEN history (increment 149)', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Change the profile' }).click();
  await expect(page.getByText(/Highlighted questions are reported to the federal government/)).toBeVisible();
  await expect(page.getByLabel('Middle name')).toHaveValue('SYN Middle');
  // Unified pass (U-EXPAND): supplementary sections start closed once their required answers are
  // given; open them as a user would.
  await openSection(page, 'Adoption, guardianship and ICWA');
  // A child (born 2024): the adoption, guardianship and ICWA questions are required; DOB is too
  // once saved; marital status is not; the sex offender and safe haven checks are disabled.
  await expect(page.getByLabel(/^Date of birth.*\(required\)/)).toBeVisible();
  await expect(page.getByLabel(/^Has the child ever been legally adopted\?.*\(required\)/)).toBeVisible();
  await expect(page.getByLabel(/^ICWA Status Inquiry.*\(required\)/)).toBeVisible();
  await openSection(page, 'Marital status');
  await expect(page.getByLabel(/^Status/)).toBeVisible();
  await expect(page.getByLabel(/^Status.*\(required\)/)).toHaveCount(0);
  await expect(page.getByLabel('Sex offender registry checked')).toBeDisabled();
  await expect(page.getByLabel('Safe haven baby')).toBeDisabled();
  await expect(page.getByRole('group', { name: /Mother \(biological\) married/ })).toBeVisible();
  await expect(page.getByLabel('Primary citizenship', { exact: true })).toBeDisabled();
  await expect(page.getByLabel('Height in feet')).toHaveValue('2');
  // Increment 179 (CJAMS Person Module r43–r47): the ICWA follow-up questions.
  await expect(page.getByLabel(/^Current member or eligible/)).toHaveCount(0);
  await page.getByLabel(/^ICWA Status Inquiry/).selectOption('yes');
  await expect(page.getByLabel(/^Current member or eligible for membership\?.*\(required\)/)).toBeVisible();
  await expect(page.getByLabel(/^Name of the federally recognized tribe.*\(required\)/)).toBeVisible();
  await page.getByLabel(/^Is child ICWA under definition/).selectOption('yes');
  await page.getByLabel(/^Was legal notice sent to the tribe/).selectOption('yes');
  await expect(page.getByLabel(/^Date of notification.*\(required\)/)).toBeVisible();
  await openSection(page, 'Checks');
  await page.getByText('SEN change history').click();
  await expect(page.getByText(/Substance exposed newborn$/).first()).toBeVisible();
  await expectAccessible(page);
  // As an adult: marital status becomes required and the child questions are not.
  await page.getByLabel(/^Date of birth/).fill('1990-01-01');
  await expect(page.getByLabel(/^Status.*\(required\)/)).toBeVisible();
  await expect(page.getByRole('group', { name: /Mother \(biological\) married/ })).toHaveCount(0);
  await expect(page.getByLabel('Sex offender registry checked')).toBeEnabled();
  // Clearing a required answer stops the save before it reaches the server.
  await page.getByLabel(/^Ethnicity/).selectOption('');
  await page.getByRole('button', { name: 'Save the profile' }).click();
  await expect(page.getByText('Answer the required questions')).toBeVisible();
  await expectAccessible(page);
});

test('worker safety: the four answers clear the section count; a reason is optional (CW-ASMT-005)', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Change the profile' }).click();
  await openSection(page, 'Worker safety');
  const section = page.locator('fieldset', {
    has: page.getByRole('button', { name: 'Hide the fields of Worker safety', exact: true }),
  });
  for (const q of [
    'Danger to self?',
    'Appearance of mentally impaired?',
    'Danger to worker?',
    'Signs of mental illness?',
  ])
    await section.getByRole('group', { name: q }).getByLabel('No', { exact: true }).check();
  // The reasons stay empty: they are not counted as required (the section said "4 required left").
  await expect(section.locator('.ds-fg-status')).toHaveText('Required done');
});

test('address cards: current address, known danger; the address form (increment 149)', async ({ page }) => {
  await page.getByRole('tab', { name: 'Address', exact: true }).click();
  await expect(page.getByText(/1 SYN Street/).first()).toBeVisible();
  await expect(page.getByText(/ended/).first()).toBeVisible();
  await expect(page.getByRole('radio', { name: /Current address.*2 SYN Avenue/ })).toBeChecked();
  await expect(page.getByText(/No known danger/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Add address' }).click();
  const form = page.getByRole('group', { name: 'Add address' });
  await expect(form.getByLabel('Is this a household member')).toBeVisible();
  await expect(form.getByLabel('Known danger at address? (required)')).toBeVisible();
  await expect(form.getByLabel('State (required)')).toBeVisible();
  await expect(form.getByLabel('Zip code (required)')).toBeVisible();
  await expect(
    form.getByLabel('Address type (required)').getByRole('option', { name: 'Permanent home' }),
  ).toBeAttached();
  await expectAccessible(page);
});

test('contact info: a phone grid and an e-mail grid with the e-mail type (increment 149)', async ({
  page,
}) => {
  await page.getByRole('tab', { name: 'Contact info' }).click();
  await expect(page.getByRole('heading', { name: 'Phone', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'E-mail', exact: true })).toBeVisible();
  const grid = (name: string) =>
    page.locator('section', { has: page.getByRole('heading', { name, exact: true }) });
  await expect(
    grid('E-mail')
      .getByText(/avery@example\.test/)
      .first(),
  ).toBeVisible();
  await expect(grid('Phone').getByText(/avery@example\.test/)).toHaveCount(0);
  await expect(
    grid('Phone')
      .getByText(/555-0100/)
      .first(),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Add e-mail address' }).click();
  const form = page.getByRole('group', { name: 'Add e-mail address' });
  await expect(form.getByLabel('Type (required)')).toBeVisible();
  await expect(form.getByLabel('Primary e-mail')).toBeVisible();
  await page.getByRole('button', { name: 'Add phone number' }).click();
  const phone = page.getByRole('group', { name: 'Add phone number' });
  await expect(phone.getByLabel('Type (required)').getByRole('option', { name: 'Email' })).toHaveCount(0);
  await expectAccessible(page);
});

test('living arrangement: the caregivers are related people (increment 149)', async ({ page }) => {
  await page.getByRole('tab', { name: 'Living arrangement' }).click();
  await page.getByRole('button', { name: 'Add living arrangement' }).click();
  await expect(page.getByRole('combobox', { name: /Primary caregiver/ })).toBeVisible();
  await expect(
    page
      .getByRole('combobox', { name: /Primary caregiver/ })
      .getByRole('option', { name: 'Jordan Testcase' }),
  ).toBeAttached();
  await expect(page.getByLabel('Living arrangement prior to placement')).toBeVisible();
  await expectAccessible(page);
});

test('health is marked sensitive', async ({ page }) => {
  await page.getByRole('tab', { name: 'Health' }).click();
  await expect(page.getByText('Sensitive · views are recorded')).toBeVisible();
  await expect(page.getByText(/Psychotropic medication/).first()).toBeVisible();
  await expectAccessible(page);
});

test('18-21: the extended foster care conditions (increment 97; label 248)', async ({ page }) => {
  await page.getByRole('tab', { name: '18-21' }).click();
  await expect(page.getByRole('heading', { name: /Extended foster care conditions/ })).toBeVisible();
  await expect(
    page.getByRole('row', { name: /employed at least 80 hours per month Yes Employment: SYN Cafe/ }),
  ).toBeVisible();
  await expectAccessible(page);
});

test('profile tabs in CJAMS order; Military keeps configured records (increment 115)', async ({ page }) => {
  // Increment 200: grouped (Identity, Contact and address, Health, Education and work, Finance,
  // Transition); every tab kept, the CJAMS order within each group.
  const tabs = page.getByRole('tablist', { name: 'Person profile' }).getByRole('tab').locator('.label');
  await expect(tabs).toHaveText([
    'Profile',
    'Relationships',
    // Increment 158 (F5).
    'Duplicates and merges',
    'Address',
    'Living arrangement',
    'Contact info',
    'Health',
    // Increment 230 (OOH-D-46): Health › Hospitalization.
    'Hospitalization',
    'Education',
    'Employment',
    // Increment 248 (B3): 18-21 before Military.
    '18-21',
    'Military',
    'Finance',
    'Life skills',
    'NYTD',
    // Increment 188 (IVE-FC-8): shown to users who read IV-E determinations.
    'Foster care history',
  ]);
  await page.getByRole('tab', { name: 'Military' }).click();
  await expect(page.getByRole('heading', { name: 'Military service' })).toBeVisible();
  await expect(page.getByText('Army', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add military service' }).click();
  await expect(page.getByRole('combobox', { name: /Branch/ })).toBeVisible();
  await expectAccessible(page);
});
