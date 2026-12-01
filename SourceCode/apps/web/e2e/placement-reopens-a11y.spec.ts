import { expect, test } from '@playwright/test';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { placementTab } from './fixtures-ooh-228';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** UI refinement 2026-11-17: the Court parts are tabs; open one by its name. */
const courtTab = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('tab', { name: new RegExp('^' + name) }).click();

/**
 * Increment 184 (placement, court and permanency re-walk): the reopened rows on the screens, with
 * zero WCAG 2.1 AA violations at desktop and 390 px.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('removal and placement: hospitalization block, exit warning and the connected CPS records', async ({
  page,
}) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  // Increment 228: the placement row actions are in the row's details on the Placement tab.
  await placementTab(page);
  await page.getByRole('button', { name: /^View Placement · Relative Foster Care/ }).click();
  // OOH-42: the open runaway arrangement is named before a permanent exit is sent.
  await page.getByText('Exit this placement').click();
  await expect(page.getByText('End the living arrangement first')).toBeVisible();
  await expect(page.getByText(/open living arrangement: Runaway or missing/)).toBeVisible();
  // OOH-51: the CJAMS hospitalization fields.
  await page
    .getByRole('group', { name: 'Create a living arrangement' })
    .getByLabel(/^Type/)
    .selectOption('er-medical');
  const hospital = page.getByRole('group', { name: 'Hospitalization' });
  await expect(
    hospital.getByText(/Type of hospitalization: worked out from the living arrangement/),
  ).toBeVisible();
  for (const label of [
    'Number of days with medical necessity',
    'Room phone',
    'Address',
    'Zip code',
    'Actual placement after discharge',
    'Discharge diagnoses',
  ])
    await expect(hospital.getByLabel(label, { exact: true })).toBeVisible();
  await hospital.getByLabel('Discharged').selectOption('yes');
  await expect(hospital.getByLabel('Discharge date')).toBeVisible();
  await hospital.getByLabel('Inpatient admission').selectOption('yes');
  await expect(hospital.getByLabel('Admission date')).toBeVisible();
  // CC-10: labels, not keys, in the connected CPS records.
  await expect(page.getByText(/Contact: Home visit/)).toBeVisible();
  await expect(
    page.getByText(/Assessment: Safety Assessment: CPS Response · Safe with a safety plan · Approved/),
  ).toBeVisible();
  await expectAccessible(page);
});

test('court and permanency: hearing types, saved hearing details, plan comments and read-only GAP answers', async ({
  page,
}) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Court', exact: true }).click();
  await courtTab(page, 'Hearing Details');
  // ADP-10: the saved details read back on the concluded hearing.
  await expect(
    page.getByText(/Hearing type: Review, TPR\/Guardianship - Uncontested · Magistrate SYN Magistrate/),
  ).toBeVisible();
  await expect(page.getByText(/No further involvement with the court/).first()).toBeVisible();
  await page.getByRole('button', { name: /^Update the adjudicatory hearing/ }).click();
  const types = page.getByRole('group', { name: 'Hearing type' });
  await expect(types.getByLabel('Adjudicatory')).toBeChecked();
  await expect(types.getByLabel('TPR/Guardianship - Contested')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Permanency' }).click();
  // ADP-1: the concurrent established date and the goal comments.
  await expect(page.getByText('SYN primary goal comment')).toBeVisible();
  await expect(page.getByText('SYN concurrent goal comment')).toBeVisible();
  // Increment 235 (B10): both plans show their Plan Established Date.
  await expect(page.getByText(/\(established /)).toHaveCount(2);
  await expectAccessible(page);
  // GAP-14: an approved disclosure shows its saved answers, read-only (increment 268: on the
  // planning page's Disclosure checklist step).
  await page.getByRole('tab', { name: 'Guardianship' }).click();
  await page.getByRole('link', { name: /^3\. Disclosure checklist/ }).click();
  const disclosure = page.getByRole('region', { name: 'Guardianship disclosure checklist' });
  await expect(disclosure.getByText('Approved')).toBeVisible();
  await expect(disclosure.getByRole('button', { name: /Save/ })).toHaveCount(0);
  const to = disclosure.getByLabel(/Who received the disclosure/);
  await expect(to).toHaveValue('SYN Guardian Rowe');
  await expect(to).not.toBeEditable();
  await expectAccessible(page);
});

test('record a removal: required caregiver fields and the disability detail', async ({ page }) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  // OOH-13; increment 242 (B4): the caregiver's address and Address Verified are the starred fields.
  await expect(page.getByLabel('Primary Caregiver', { exact: true })).toBeVisible();
  await expect(page.getByLabel(/^Address of Primary Caregiver \(required\)/)).toBeVisible();
  await expect(page.getByRole('group', { name: 'Address Verified (required)' })).toBeVisible();
  await expect(
    page.getByRole('group', { name: 'Child Home Address Same as Primary Caregiver address?' }),
  ).toBeVisible();
  // OOH-17: the disability Yes detail (increment 242: Select Disability).
  await page.getByRole('radio', { name: 'Select Disability' }).check();
  await page
    .getByRole('group', { name: 'Attention deficit hyperactivity disorder' })
    .getByLabel('Yes')
    .check();
  await expect(page.getByLabel('Evaluation date')).toBeVisible();
  await expect(page.getByLabel('Personal hygiene')).toBeVisible();
  await expect(page.getByLabel('Special needs')).toBeVisible();
  await expectAccessible(page);
});
