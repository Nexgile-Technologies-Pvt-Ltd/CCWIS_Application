import { expect, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { healthApi, openHealth, sub } from './fixtures-person-health';
import { pickSection } from './sub-sections';

/**
 * Video 10 validation (increments 216–218; spec C-2.5, part B §B9): Person profile › Health. The
 * sub-menu in the reference order with an icon each; the Person Health Summary (date range,
 * Search, Print, Expand all) rolling every sub-section up; a sub-section grid with exactly the B9
 * columns and Add; the psychotropic consent asked and required; the medication's refill, change
 * and audit log; out-of-home Medical Assistance and the exam schedule. Zero WCAG 2.2 AA violations.
 * The other sub-sections: person-health-video10-sections-a11y.spec.ts. Synthetic data only.
 */
test('the B9 sub-menu and the Person Health Summary', async ({ page }) => {
  await healthApi(page);
  await openHealth(page);
  await expect(sub(page).getByRole('tab', { includeHidden: true }).locator('.label')).toHaveText([
    'Person Health Summary',
    'Examination',
    'Birth/Neonatal Information',
    'Reproductive Health',
    'Hospitalization',
    'Immunization',
    'Behavioral Health/Substance Use',
    'Disabilities/Special Needs',
    'Family History',
    'Feeding Information',
    'Insurance Information',
    'Conditions/Disorders',
    'Medication Including Psychotropic',
    'Provider Information',
    'Mobility/Speech',
    'Sleeping',
    'Elimination',
    'Health Passport',
  ]);
  await page
    .getByRole('search', { name: 'Health summary' })
    .getByRole('button', { name: 'Expand all' })
    .click();
  await expect(page.getByText('Examination (1)')).toBeVisible();
  await expect(page.locator('summary', { hasText: 'Medication Including Psychotropic (2)' })).toBeVisible();
  await page.getByLabel('Search health records').fill('SYN-med');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('Examination (0)')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print the summary' })).toBeVisible();
  // The profile's full list stays below, with Add health record.
  await expect(page.getByRole('heading', { name: 'All health records' })).toBeVisible();
  await expectAccessible(page);
});

test('Examination: the B9 columns, the out-of-home schedule alert, and Add with the required answers', async ({
  page,
}) => {
  const sent = await healthApi(page);
  await openHealth(page);
  await pickSection(sub(page), 'tab', { name: 'Examination' });
  const grid = page.getByRole('table', { name: /^Examination/ });
  for (const name of [
    'NATURE OF EXAM',
    'APPOINTMENT DATE',
    'NEXT APPOINTMENT DATE',
    'SPECIALTY EXAM',
    'PROVIDER INFO',
  ])
    await expect(grid.getByRole('columnheader', { name: new RegExp(`^${name}`) }).first()).toBeVisible();
  await expect(grid.getByText('Dental exam')).toBeVisible();
  await expect(page.getByText('5-day physical overdue')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Out-of-home exam schedule' })).toBeVisible();
  await page.getByRole('button', { name: 'Add examination' }).click();
  await page.getByRole('button', { name: 'Save examination' }).click();
  await expect(page.getByText('Enter nature of exam.').first()).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel(/^Nature of exam/).selectOption('five-day-physical');
  await page.getByLabel(/^Appointment date/).fill('2026-10-04');
  await page.getByLabel(/^Provider info/).fill('SYN Pediatric Clinic');
  await page.getByRole('button', { name: 'Save examination' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]!.body).toEqual({
    type: 'assessment',
    fromOn: '2026-10-04',
    provider: 'SYN Pediatric Clinic',
    details: { examination: { natureOfExam: 'five-day-physical' } },
  });
});

test('Medication: psychotropic asks the consent; refill, change and the audit log', async ({ page }) => {
  await healthApi(page);
  await openHealth(page);
  await pickSection(sub(page), 'tab', { name: 'Medication Including Psychotropic' });
  const grid = page.getByRole('table', { name: /^Medication Including Psychotropic/ });
  for (const name of ['MEDICATION NAME', 'DOSAGE', 'FREQUENCY', 'DATE PRESCRIBED', 'STARTED', 'DISCONTINUED'])
    await expect(grid.getByRole('columnheader', { name: new RegExp(`^${name}`) }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Add medication' }).click();
  await expect(page.getByLabel(/^Informed consent given by/)).toHaveCount(0);
  await page.getByLabel('Psychotropic medication').check();
  await expect(page.getByLabel(/^Informed consent given by/)).toBeVisible();
  await expect(page.getByLabel(/^Consent document/)).toBeVisible();
  await page.getByRole('button', { name: 'Save medication' }).click();
  await expect(page.getByText('Enter consent document.').first()).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: /^View the medication SYN-med A/ }).click();
  await expect(page.getByText('10/20/2026 · quantity 30')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refill this medication' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Medication change' })).toBeVisible();
  await page.getByRole('button', { name: 'Show the audit log' }).click();
  await expect(page.getByRole('table', { name: 'Audit log' }).getByText('Dosage: 2 mg → 5 mg')).toBeVisible();
  await expectAccessible(page);
});

test('Insurance: Medical Assistance shown automatically while in out-of-home care', async ({ page }) => {
  await healthApi(page);
  await openHealth(page);
  await pickSection(sub(page), 'tab', { name: 'Insurance Information' });
  const grid = page.getByRole('table', { name: /^Insurance Information/ });
  await expect(grid.getByText('Medical Assistance (Medicaid)')).toBeVisible();
  await expect(grid.getByText(/Automatic while in out-of-home care \(case SVC-26-00010\)/)).toBeVisible();
  await expectAccessible(page);
});
