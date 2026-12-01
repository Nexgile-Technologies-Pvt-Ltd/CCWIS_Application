import { expect, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { FINDINGS_CASE } from './fixtures-findings';
import { mockApi } from './mock-api';

/**
 * Increment 153 (CJAMS CPS-IR video 1 @62m00s–70m34s): the maltreatment allegation lists, required
 * markers, provider lock and HISTORY; the findings panel, the "NEGLECT INDICATED" pop-up and the audit
 * grid; Status * and Disposition * at completion; the header Status / Decision; the CPS intake report.
 * Zero WCAG 2.1 AA violations. Synthetic data only.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

const open = async (page: import('@playwright/test').Page, tab: string) => {
  await page.goto(`/app/investigation/cases/${FINDINGS_CASE.id}`);
  await page.getByRole('tab', { name: tab, exact: true }).click();
};

test('allegation: CJAMS lists, required fields, provider lock and history', async ({ page }) => {
  await open(page, 'Maltreatment allegation');
  // UI refinement 2026-11-17: the header shows the same words as labelled facts (separate elements).
  await expect(page.locator('.item-head .who').first()).toHaveText(
    /Victim:\s*Avery Testcase\s*\|\s*Maltreatment type:\s*Neglect/,
  );
  await page.getByText('Record maltreatment').first().click();
  const characteristics = page.getByRole('group', { name: 'Maltreatment Characteristics' });
  await expect(characteristics).toBeVisible();
  await expect(characteristics.getByText('Lack of Supervision, Nutritional Deprivation')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Area of Injuries' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Injury Characteristics' })).toBeVisible();
  await expect(page.getByLabel('Injury Characteristics Comments')).toBeVisible();
  // Provider Involved Maltreatment is locked until "Change Provider involved Maltreatment?".
  const provider = page.getByRole('group', { name: 'Provider Involved Maltreatment' });
  await expect(provider.getByRole('radio', { name: 'Yes' })).toBeDisabled();
  await page.getByLabel('Change Provider involved Maltreatment?').check();
  await expect(provider.getByRole('radio', { name: 'Yes' })).toBeEnabled();
  // The starred fields: SAVE says what is missing.
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Please enter valid Time of Incident')).toBeVisible();
  await expect(page.getByText('Please enter valid Maltreatment Characteristics Comments')).toBeVisible();
  await page.getByRole('button', { name: /^History/ }).click();
  await expect(page.getByRole('table', { name: 'Allegation history' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Lack of Supervision', exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('findings: grid with relationship, the neglect indicated pop-up and the audit grid', async ({
  page,
}) => {
  await open(page, 'Allegations and findings');
  const grid = page.getByRole('table', { name: /Finding for Avery Testcase/ });
  for (const h of [
    'Victim Name',
    'Maltreatment Type',
    'Alleged Maltreator',
    'Relationship to Maltreator',
    'Findings',
    'Action',
  ])
    await expect(grid.getByRole('columnheader', { name: h })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Biological Child' })).toBeVisible();
  await expect(page.getByLabel('Alleged Victim(s) Explanation: (account of what occurred)')).toHaveValue(
    'SYN: the child said no one came home.',
  );
  const audit = page.getByRole('table', { name: /Changes to the finding/ });
  await expect(audit.getByRole('columnheader', { name: 'Previous info' })).toBeVisible();
  await expect(audit.getByRole('cell', { name: 'Unsubstantiated' })).toBeVisible();
  await expectAccessible(page);

  // Choosing a finding opens its pop-up; SAVE sends the finding with its elements.
  let sent: unknown = null;
  await page.route(`**/investigation/cases/${FINDINGS_CASE.id}/findings/al-153`, async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ json: {} });
  });
  await page.getByRole('button', { name: /^Edit the finding/ }).click();
  const dialog = page.getByRole('dialog', { name: 'NEGLECT INDICATED' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Neglect of Avery Testcase is "INDICATED".')).toBeVisible();
  await expect(dialog.getByLabel("3) The victim was a child (child's DOB)")).toHaveValue('2024-03-03');
  await expect(dialog.getByRole('checkbox', { name: 'Harm to a child', exact: true })).toBeChecked();
  await expectAccessible(page);
  await dialog.getByRole('checkbox', { name: /substantial risk of harm/ }).check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(() => sent)
    .toMatchObject({
      finding: 'indicated',
      answers: { circumstances: ['harm', 'substantial-risk'] },
    });
});

test('completion: Status * defaults to Completed, Disposition * lists the CJAMS values', async ({ page }) => {
  await open(page, 'Completion');
  await expect(page.getByLabel('Status')).toHaveValue('completed');
  await expect(page.getByLabel('Disposition').locator('option')).toHaveText([
    '- Select -',
    'Recommend for closure',
    'Recommend for Transfer',
  ]);
  // The header's Status / Decision while the case is worked.
  await expect(page.getByText('Accepted / Screen In')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  await expect(page.getByRole('button', { name: 'CPS intake report' })).toBeVisible();
  await expectAccessible(page);
});
