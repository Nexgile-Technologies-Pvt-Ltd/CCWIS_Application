import { expect, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSONS } from './fixtures-cps-ir';
import { MENU, openYtp, version, ytpApi } from './fixtures-ytp-240';
import { pickSection } from './sub-sections';

/**
 * Increment 240 (OOH-47, OOH-48, OOH-49; part B, B14): the youth transition plan under the
 * Services tab. "+Youth Transition Plan" with the Version Generation Filters and "YTP created
 * successfully"; the list (Select Plan / Child Name / Creation Date / Start Date / End Date / Status
 * / Action); "My Youth Transition Plan & Meeting Summary" with the left domain menu (an icon and a
 * done mark per page), the automatic fields and their info buttons, a page's Save and its message;
 * YTP MEETING's upload grid and its message; Send For Approval to a chosen supervisor; the
 * supervisor's "Please confirm decision : Approved"; Copy Version with the B14 confirmation. Zero
 * WCAG 2.2 AA violations at every configured width. Synthetic data only.
 */

test('+Youth Transition Plan: the Version Generation Filters, a confirmation, then YTP created successfully', async ({
  page,
}) => {
  const calls = await ytpApi(page, []);
  const ytp = await openYtp(page);
  await expect(ytp.getByText('No youth transition plan for this youth yet.')).toBeVisible();
  await ytp.getByRole('button', { name: 'Youth Transition Plan', exact: true }).click();
  const filters = ytp.getByRole('group', { name: 'Youth Transition Plan Version Generation Filters' });
  await expect(filters.getByRole('radio', { name: 'Period Range' })).toBeChecked();
  await expect(filters.getByLabel(/^Period/).getByRole('option')).toHaveText([
    '0–60 days',
    '61 days – 6 months',
  ]);
  await filters.getByRole('radio', { name: 'Date Range' }).check();
  await filters.getByLabel(/^Start Date/).fill('2026-11-01');
  await expectAccessible(page);
  await filters.getByRole('button', { name: 'Create', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create youth transition plan' });
  await expect(dialog).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Yes, create' }).click();
  await expect
    .poll(() => calls.find((c) => c.path === 'create')?.body)
    .toEqual({ youthPersonId: PERSONS.child.id, rangeType: 'date', startOn: '2026-11-01' });
  await expect(ytp.getByText('YTP created successfully').first()).toBeVisible();
});

test('the list, the domain menu, the automatic fields with their info buttons, and a page Save', async ({
  page,
}) => {
  const calls = await ytpApi(page, [version()]);
  const ytp = await openYtp(page);
  const list = ytp.getByRole('table', { name: 'Youth transition plans' });
  for (const name of [
    'Select Plan',
    'Child Name',
    'Creation Date',
    'Start Date',
    'End Date',
    'Status',
    'Action',
  ])
    await expect(list.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(list.getByRole('button', { name: /Send for approval/ })).toBeVisible();
  await expect(
    ytp.getByRole('heading', { name: 'My Youth Transition Plan & Meeting Summary' }),
  ).toBeVisible();
  const menu = ytp.getByRole('tablist', { name: 'Youth transition plan sections' });
  for (const m of MENU)
    await expect(menu.getByRole('tab', { name: m.label, exact: true, includeHidden: true })).toHaveCount(1);
  // PO 2026-11-11: the domain menu is now a row of tabs above the plan (second-level menu); a row
  // of tabs carries no group headings (EDUCATION & EMPLOYMENT, WELL-BEING & CIVIC ENGAGEMENT).
  // Automatic: Age, with its source.
  await expect(ytp.getByText('Female')).toBeVisible();
  const ageInfo = ytp.getByRole('button', { name: 'Data source: Age' });
  await ageInfo.click();
  await expect(ageInfo).toHaveAttribute('aria-expanded', 'true');
  await expect(
    ytp.getByRole('status').filter({ hasText: "Automatic: worked out from the youth's date of birth" }),
  ).toBeVisible();
  // User input.
  await ytp.getByRole('button', { name: 'Data source: Pronouns' }).click();
  await expect(ytp.getByRole('status').filter({ hasText: /^User input/ })).toBeVisible();
  await expectAccessible(page);
  // EDUCATION: its own Save and message.
  await pickSection(menu, 'tab', { name: 'EDUCATION', exact: true });
  await expect(ytp.getByRole('textbox', { name: /^Education Goal/ })).toHaveValue('SYN: finish high school.');
  await ytp.getByRole('textbox', { name: 'Progress on Education Goals' }).fill('SYN: on track.');
  await expectAccessible(page);
  await ytp.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(() => calls.find((c) => c.method === 'PUT')?.path)
    .toBe('/api/v1/casework/transition-plans/SYN-ytp-1/sections/education');
  expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
    answers: { goal: 'SYN: finish high school.', moreSchool: 'yes', progress: 'SYN: on track.' },
  });
  await expect(ytp.getByText('Education details entered successfully').first()).toBeVisible();
});

test('YTP MEETING: the signatures and the documents upload grid with its message', async ({ page }) => {
  await ytpApi(page, [version({ sections: { meeting: { youthSignedOriginal: true } } })]);
  const ytp = await openYtp(page);
  await pickSection(ytp, 'tab', { name: 'YTP MEETING' });
  await expect(
    ytp.getByRole('checkbox', { name: "Youth's Signature obtained on original document" }),
  ).toBeVisible();
  const docs = ytp.getByRole('table', { name: 'Uploaded documents' });
  for (const name of [
    'DOCUMENT NAME',
    'DOCUMENT TITLE',
    'DOCUMENT DATE',
    'CATEGORY',
    'SUBCATEGORY',
    'ACTION',
  ])
    await expect(docs.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(ytp.getByText('Please select Youth signed document')).toBeVisible();
  await expect(ytp.getByRole('button', { name: 'Upload document' })).toBeDisabled();
  await ytp.getByLabel(/^Document title/).fill('SYN youth signature page');
  await expect(ytp.getByRole('button', { name: 'Upload document' })).toBeEnabled();
  await expectAccessible(page);
});

test('Send For Approval to a chosen supervisor: YTP submitted successfully', async ({ page }) => {
  const calls = await ytpApi(page, [version()]);
  const ytp = await openYtp(page);
  await ytp
    .getByRole('table', { name: 'Youth transition plans' })
    .getByRole('button', { name: /Send for approval/ })
    .click();
  const send = ytp.getByRole('group', { name: 'Send For Approval' });
  await send.getByLabel(/^Supervisor/).selectOption({ label: 'SYN Supervisor Park' });
  await expectAccessible(page);
  await send.getByRole('button', { name: 'Send for approval' }).click();
  await expect
    .poll(() => calls.find((c) => c.path.endsWith('/transition-plans/SYN-ytp-1/transitions/submit'))?.body)
    .toEqual({ supervisorId: 'SYN-sup-1' });
  await expect(ytp.getByText('YTP submitted successfully').first()).toBeVisible();
});

test('the supervisor confirms Approved: YTP approved successfully', async ({ page }) => {
  const calls = await ytpApi(page, [
    version({
      id: 'SYN-ytp-2',
      versionNo: 2,
      status: 'submitted',
      statusLabel: 'Pending',
      editable: false,
      submittedOn: '2026-11-04',
      supervisorName: 'SYN Supervisor Park',
      checks: [],
      approval: { id: 'SYN-ap-ytp-2', version: 1 },
    }),
    version({
      status: 'approved',
      statusLabel: 'Approved',
      editable: false,
      approvedOn: '2026-10-20',
      checks: [],
    }),
  ]);
  const ytp = await openYtp(page);
  await expect(ytp.getByText('Pending').first()).toBeVisible();
  const decision = ytp.getByRole('group', { name: 'Supervisor decision' });
  await expect(decision.getByRole('button', { name: 'Return' })).toBeDisabled();
  await expectAccessible(page);
  await decision.getByRole('button', { name: 'Approve' }).click();
  const confirm = page.getByRole('dialog', { name: 'Confirm decision' });
  await expect(confirm.getByText('Please confirm decision : Approved')).toBeVisible();
  await expectAccessible(page);
  await confirm.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect
    .poll(() => calls.find((c) => c.path.endsWith('/work/approvals/SYN-ap-ytp-2/decide'))?.body)
    .toMatchObject({ decision: 'approve' });
  await expect(ytp.getByText('YTP approved successfully').first()).toBeVisible();
});

test('Copy Version: the B14 confirmation (NO / YES), then YTP copied successfully', async ({ page }) => {
  const calls = await ytpApi(page, [
    version({
      status: 'approved',
      statusLabel: 'Approved',
      editable: false,
      approvedOn: '2026-10-20',
      checks: [],
      canCopy: true,
    }),
  ]);
  const ytp = await openYtp(page);
  await ytp.getByRole('button', { name: /Copy version/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Copy Version' });
  await expect(
    dialog.getByText(
      'Are you sure you want to create a new copy of version to retrieve all the user input information from the source version and retrieve all current auto-populated information from the system ?',
    ),
  ).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'NO' })).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'YES' }).click();
  await expect.poll(() => calls.some((c) => c.path.endsWith('/transition-plans/SYN-ytp-1/copy'))).toBe(true);
  await expect(ytp.getByText('YTP copied successfully').first()).toBeVisible();
});

/** Demo validation of video 15 (B14 Download): the print holds every page of the plan, not only the open one. */
test('Download prints the whole plan: every page is rendered read-only while printing', async ({ page }) => {
  await ytpApi(page, [version()]);
  const ytp = await openYtp(page);
  // Keep the print dialog from opening; count the pages rendered for it instead.
  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => {
      (window as unknown as { printed: number }).printed += 1;
      (window as unknown as { pages: number }).pages = document.querySelectorAll('.print-page').length;
    };
  });
  await ytp.getByRole('button', { name: /^Download/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { pages: number }).pages)).toBe(MENU.length);
  // Back to the single-page layout afterwards.
  await expect(ytp.locator('.print-page')).toHaveCount(0);
  await expect(ytp.getByRole('tablist', { name: 'Youth transition plan sections' })).toBeVisible();
});

/**
 * Demo validation of video 15 (B14 YTP meeting): an upload or removal on the meeting page reloads
 * the plan; what the worker typed but has not saved yet stays on the page.
 */
test('removing a document on YTP MEETING keeps the unsaved answers of the page', async ({ page }) => {
  await ytpApi(page, [
    version({
      documents: [
        {
          documentId: 'SYN-doc-1',
          name: 'SYN-signature-page.pdf',
          title: 'SYN youth signature page',
          date: '2026-11-01',
          category: 'signed-agreements',
          categoryLabel: 'Signed agreements',
          subcategory: 'youth-signed',
          subcategoryLabel: 'Youth signed document',
        },
      ],
    }),
  ]);
  const ytp = await openYtp(page);
  await pickSection(ytp, 'tab', { name: 'YTP MEETING' });
  const facilitated = ytp.getByRole('textbox', { name: /^YTP Meeting Facilitated By/ });
  await facilitated.fill('SYN Case Worker');
  await ytp.getByRole('button', { name: /^Remove SYN youth signature page/ }).click();
  await expect(ytp.getByText('Document removed from the plan').first()).toBeVisible();
  await expect(facilitated).toHaveValue('SYN Case Worker');
});

test('FINANCIAL EMPOWERMENT: money is typed in dollars, shown in dollars and saved as whole cents', async ({
  page,
}) => {
  const calls = await ytpApi(page, [
    version({
      sections: { financial: { savedAmount: 40050 } },
      initial: { financial: { savedAmount: 40050 } },
    }),
  ]);
  const ytp = await openYtp(page);
  await pickSection(ytp.getByRole('tablist', { name: 'Youth transition plan sections' }), 'tab', {
    name: 'FINANCIAL EMPOWERMENT',
    exact: true,
  });
  await expect(ytp.getByRole('textbox', { name: /^Amount Currently Saved/ })).toHaveValue('400.50');
  const goal = ytp.getByRole('textbox', { name: /^Savings for exiting foster care: Goal \$/ });
  await goal.pressSequentially('2500.05');
  await expect(goal).toHaveValue('2500.05');
  await expectAccessible(page);
  await ytp.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(() => calls.find((c) => c.method === 'PUT')?.path)
    .toBe('/api/v1/casework/transition-plans/SYN-ytp-1/sections/financial');
  expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
    answers: { savingsGoal: 250005, savedAmount: 40050 },
  });
});
