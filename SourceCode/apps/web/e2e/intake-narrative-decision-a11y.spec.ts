import { expect, test } from '@playwright/test';
import { REPORT_DRAFT } from './fixtures-cps-ir';
import { IR_REQUEST_DRAFT } from './fixtures-info-referral';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 148 (video fidelity, CJAMS intake Narrative and Decision tabs): the CJAMS communication
 * values, the jurisdiction list, State and County lists, the anonymous reporter for CPS only, the
 * rich-text narrative with its last-updated time and the History Clearance Information box, the
 * Decision tab's Status and grid, and the narrative from the intake list. Zero WCAG 2.1 AA
 * violations (engineering-standard §5.5). Synthetic fixtures only.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('report details: communication values, jurisdiction, reporter State and County, anonymous for CPS', async ({
  page,
}) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=received`);
  const channel = page.getByRole('group', { name: 'How did the report reach you?' });
  for (const label of ['E-mail', 'Face to Face', 'Fax', 'Hand Delivered', 'Other', 'Phone'])
    await expect(channel.getByRole('radio', { name: label, exact: true })).toBeVisible();
  await expect(page.getByLabel('Jurisdiction')).toHaveValue('SYN County');
  await expect(page.getByLabel('Jurisdiction').locator('option')).toHaveText([
    'Select',
    'SYN County',
    'SYN North County',
  ]);
  await expect(page.getByLabel('The reporter wants to stay anonymous')).toBeVisible();
  await page.getByText("Reporter's address").click();
  await expect(
    page.getByLabel('State', { exact: true }).locator('option', { hasText: 'Minnesota' }),
  ).toHaveCount(1);
  await expect(page.getByLabel('County', { exact: true }).locator('option')).toHaveText([
    'Select',
    'SYN County',
    'SYN North County',
  ]);
  await expect(page.getByText('Created')).toBeVisible();
  await expectAccessible(page);
});

test('narrative: rich text with its toolbar, last-updated time, required History Clearance Information', async ({
  page,
}) => {
  // CPS-008: the narrative is on Report details; CPS-022: the History Clearance Information on
  // History clearance.
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=received`);
  const narrative = page.getByRole('textbox', { name: /What the reporter described/ });
  await expect(narrative.locator('strong')).toHaveText('SYN narrative:');
  const toolbar = page.getByRole('toolbar', { name: /What the reporter described.* formatting/ });
  for (const name of ['Bold', 'Italic', 'Underline', 'Strike-through', 'Heading 1', 'Heading 2'])
    await expect(toolbar.getByRole('button', { name })).toBeVisible();
  await expect(page.getByText(/Narrative last updated: /)).toBeVisible();
  await expect(page.getByRole('textbox', { name: /History Clearance Information/ })).toHaveCount(0);
  await expectAccessible(page);
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=history`);
  const history = page.getByRole('textbox', { name: /History Clearance Information.*required/ });
  await expect(history).toHaveAttribute('aria-required', 'true');
  await history.click();
  await page
    .getByRole('toolbar', { name: 'History Clearance Information formatting' })
    .getByRole('button', { name: 'Bold' })
    .click();
  await page.keyboard.type('SYN prior report');
  await expect(history.locator('b, strong')).toHaveText('SYN prior report');
  await expectAccessible(page);
});

test('decision tab: Status and one row per sub-type; the supervisor column greyed', async ({ page }) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=review`);
  await expect(page.getByLabel(/^Status/)).toHaveValue('review');
  const grid = page.getByRole('table', { name: 'Intake decision by sub-type' });
  for (const h of [
    'Intake number',
    'Complaint type',
    'Sub types',
    'Intake recommendation',
    'Supervisor decision',
  ])
    await expect(grid.getByRole('columnheader', { name: h })).toBeVisible();
  await expect(grid.getByRole('row')).toHaveCount(2);
  await expect(grid.getByRole('cell', { name: 'Investigation' })).toBeVisible();
  const rec = grid.getByRole('combobox', { name: /^Intake recommendation/ });
  await rec.selectOption({ label: 'Screen In' });
  await expect(rec).toHaveValue('screen-in');
  await expect(grid.getByRole('combobox', { name: /^Supervisor decision/ })).toBeDisabled();
  await expect(page.getByLabel('Your recommendation')).toHaveCount(0);
  await expectAccessible(page);
});

test('a request intake: no anonymous reporter, the family hint, the required history clearance', async ({
  page,
}) => {
  await page.goto(`/app/intake/reports/${IR_REQUEST_DRAFT.id}?step=received`);
  await expect(page.getByLabel('The reporter wants to stay anonymous')).toHaveCount(0);
  await page.goto(`/app/intake/reports/${IR_REQUEST_DRAFT.id}?step=people`);
  await expect(page.getByText('Search and add the family members involved in this request.')).toBeVisible();
  await expect(page.getByText(/alleged victim and one alleged maltreator/)).toHaveCount(0);
  await page.goto(`/app/intake/reports/${IR_REQUEST_DRAFT.id}?step=request`);
  // A narrative saved before the editor shows as text.
  await expect(page.getByRole('textbox', { name: /What the caller described/ })).toContainText(
    'SYN caller asked where to find help with rent.',
  );
  // Increment 173 (CJAMS TC_I&R_01 r6): I&R requires the History Clearance Information too;
  // CPS-022: it is recorded on the History clearance tab.
  await page.goto(`/app/intake/reports/${IR_REQUEST_DRAFT.id}?step=history`);
  await expect(page.getByRole('textbox', { name: 'History Clearance Information' })).toHaveAttribute(
    'aria-required',
    'true',
  );
  await expectAccessible(page);
});

test('intake list: the narrative opens from the list', async ({ page }) => {
  await page.goto('/app/intake');
  await page
    .getByRole('button', { name: `View the narrative of ${REPORT_DRAFT.reportNumber}` })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: `Narrative · ${REPORT_DRAFT.reportNumber}` });
  await expect(dialog.getByText('bruising on the child’s arm.')).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
});
