import { expect, test } from '@playwright/test';
import { CASE, REPORT_DRAFT, REPORT_PENDING } from './fixtures-cps-ir';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** Increment 98 (CJAMS intake): quick person cards, the Contact tab and the CPS history clearance. */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('quick person cards: noted on the call, found on "Who is involved"', async ({ page }) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}`);
  await expect(page.getByRole('heading', { name: 'Quick person details' })).toBeVisible();
  await expect(page.getByText('SYN Quickcard', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add quick person card' })).toBeDisabled();
  await expectAccessible(page);
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=people`);
  await page.getByRole('button', { name: 'Find SYN Quickcard' }).click();
  await expect(page.getByLabel('Family name (required)').first()).toHaveValue('Quickcard');
  await expectAccessible(page);
});

test('contacts and the CPS history clearance on the report', async ({ page }) => {
  await page.goto(`/app/intake/reports/${REPORT_PENDING.id}`);
  // Increment 137: each is a section of the report.
  await page.getByRole('tab', { name: 'Contacts' }).click();
  await expect(page.getByRole('heading', { name: 'Contacts' }).first()).toBeVisible();
  await expect(page.getByText('Call back to the reporter', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record the contact' })).toBeDisabled();
  await page.getByRole('tab', { name: 'History clearance' }).click();
  await page.getByRole('button', { name: 'Run the history clearance' }).click();
  await expect(page.getByText('IR-25-00009')).toBeVisible();
  await expect(page.getByText(/case CPS-25-00004/)).toBeVisible();
  await expectAccessible(page);
});

test('documents on the report and on the CPS case (increment 102)', async ({ page }) => {
  await page.goto(`/app/intake/reports/${REPORT_PENDING.id}`);
  await page.getByRole('tab', { name: 'Documents' }).click();
  await expect(page.getByRole('heading', { name: 'Documents', exact: true }).first()).toBeVisible();
  await expectAccessible(page);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Documents' }).click();
  // Increment 253: the band and the panel are both named Documents; the panel is the last.
  await expect(page.getByRole('heading', { name: 'Documents', exact: true }).last()).toBeVisible();
  // Increment 141: the shared upload dialog.
  await page.getByRole('button', { name: 'Upload a document' }).click();
  const dialog = page.getByRole('dialog', { name: 'Upload a document' });
  await expect(dialog.getByText('PDF, JPEG, PNG or Word (.docx), up to 25 MB.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Upload' })).toBeDisabled();
  await dialog.getByLabel('File (required)').setInputFiles({
    name: 'syn-notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('SYN'),
  });
  await expect(dialog.getByText(/That kind of file is not accepted/)).toBeVisible();
  await expect(dialog.getByLabel('Title (required)')).toHaveValue('syn-notes');
  await expectAccessible(page);
  await dialog.getByLabel('File (required)').setInputFiles({
    name: 'syn-referral.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\nSYN\n%%EOF\n'),
  });
  await expect(dialog.getByText(/That kind of file is not accepted/)).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Upload' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});

test('the case Summary: intake, reporter, danger to worker, children, narrative (increment 103)', async ({
  page,
}) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Summary', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Summary', exact: true }).last()).toBeVisible();
  await expect(page.getByText('SYN Elementary School')).toBeVisible();
  await expect(page.getByText('YES', { exact: true })).toBeVisible();
  await expect(page.getByText(/left alone for two days/)).toBeVisible();
  await expectAccessible(page);
});

test('meetings, consult reviews and visitation logs on the CPS case (increment 104)', async ({ page }) => {
  await page.goto('/app/investigation/cases/' + CASE.id);
  await page.getByRole('tab', { name: 'Contacts and visits' }).click();
  await expect(page.getByRole('heading', { name: 'Meetings, consult reviews and visits' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Meeting (1)' })).toBeVisible();
  await expect(page.getByLabel(/Type of meeting/)).toBeVisible();
  await page.getByRole('tab', { name: 'Visitation log (0)' }).click();
  await expect(page.getByText('None recorded.')).toBeVisible();
  await expectAccessible(page);
});

test('the case banner: head of household, days elapsed and related cases (increment 105)', async ({
  page,
}) => {
  await page.goto('/app/investigation/cases/' + CASE.id);
  await expect(page.getByText('Elapsed')).toBeVisible();
  await page.getByText('Related cases (1)').click();
  await expect(page.getByRole('link', { name: 'IR-25-00007' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'CPS case', exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('case notifications: the danger alert and "Identify active persons"; OK dismisses (increment 108)', async ({
  page,
}) => {
  await page.goto('/app/investigation/cases/' + CASE.id);
  const notices = page.getByRole('region', { name: 'Case notifications' });
  await expect(notices.getByText('Danger to worker was recorded at intake')).toBeVisible();
  await expect(notices.getByText('Identify active persons')).toBeVisible();
  await expectAccessible(page);
  await notices.getByRole('button', { name: 'OK' }).click();
  await expect(notices).toHaveCount(0);
});

test('the investigation summary prints from a new window; the banner shows time left (increment 109)', async ({
  page,
}) => {
  await page.goto('/app/investigation/cases/' + CASE.id);
  // The banner is the record header (the rail's due list repeats the words and folds away on tablets).
  await expect(
    page
      .locator('ds-record-header')
      .getByText(/ (left|overdue)$/)
      .first(),
  ).toBeVisible();
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Print investigation summary' }).click(),
  ]);
  await expect(
    popup.getByRole('heading', { name: `Investigation summary · ${CASE.caseNumber}` }),
  ).toBeVisible();
  await expect(popup.getByRole('heading', { name: 'Allegations and findings' })).toBeVisible();
});

test('leaving a page with an unsaved form asks first (increment 110)', async ({ page }) => {
  await page.goto('/app/investigation/cases/' + CASE.id);
  await page.getByRole('tab', { name: 'Contacts' }).click();
  // Increment 150: the note form opens from the Actions menu (CJAMS Add Notes).
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Add notes' }).click();
  await page.getByRole('textbox', { name: 'Notes' }).click();
  await page.keyboard.type('SYN unsaved note');
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'CPS cases' }).click();
  // 2026-11-18: the app's own dialog, not the browser's; Stay on page keeps the note.
  const ask = page.getByRole('alertdialog', { name: 'Unsaved changes' });
  await expect(ask).toContainText('If you leave now, your changes will be lost.');
  await expect(ask.getByRole('button', { name: 'Stay on page' })).toBeFocused();
  await ask.getByRole('button', { name: 'Stay on page' }).click();
  await expect(ask).toBeHidden();
  await expect(page).toHaveURL(new RegExp(CASE.id));
  await expect(page.getByRole('textbox', { name: 'Notes' })).toHaveValue('SYN unsaved note');
});

test('a supervisor marks a report restricted, with a reason (increment 138)', async ({ page }) => {
  await page.goto(`/app/intake/reports/${REPORT_PENDING.id}`);
  await page.getByRole('button', { name: 'Mark restricted' }).click();
  await expect(page.getByLabel(/Why restrict this record/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restrict', exact: true })).toBeDisabled();
  await expectAccessible(page);
});
