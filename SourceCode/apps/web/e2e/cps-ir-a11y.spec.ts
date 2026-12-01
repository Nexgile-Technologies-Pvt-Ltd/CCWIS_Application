import { expect, test } from '@playwright/test';
import { AR_CASE, RETENTION_DUE, RETENTION_HELD, ROH_CASE } from './fixtures-cps-ar';
import { CASE, REPORT_DRAFT, REPORT_PENDING } from './fixtures-cps-ir';
import { mockApi } from './mock-api';
import { SESSION } from './fixtures-session';
import { expectAccessible } from './axe';
import { showRail } from './rail';

/** CPS-IR screens: zero WCAG 2.1 AA violations at desktop and 390 px (engineering-standard §5.5). */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('workspace shows tiles, My Next Up grouped by urgency and the caseload', async ({ page }) => {
  await page.goto('/app/home');
  // Mockups 2026-11-06: the supervisor's former Next up is the card My Next Up (n).
  await expect(page.getByRole('heading', { name: /^My Next Up \(\d+\)$/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Overdue/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Open.*Face-to-face contact/ })).toBeVisible();
  // Increment 94 (CJAMS dashboards): intake summary with time left, cases to assign, team and service cases.
  // Increment 157: the intake summary is the CJAMS grid (TIME LEFT column).
  await expect(page.getByRole('heading', { name: 'Intake summary', exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Time left', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Assign case/ })).toBeVisible();
  // Increment 199: below 1280px the rail starts collapsed; open it to check what it shows.
  await showRail(page, 'Your week at a glance');
  await expect(page.getByRole('heading', { name: 'Team cases' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'My service cases' })).toBeVisible();
  await expectAccessible(page);
});

test('intake list and new report', async ({ page }) => {
  await page.goto('/app/intake');
  await expect(page.getByRole('link', { name: 'IR-26-00001' }).first()).toBeVisible();
  // Increment 87 (CJAMS): purpose, head of household, time left and prior reports.
  await expect(page.getByRole('columnheader', { name: /Time left/ })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /Head of household/ })).toBeVisible();
  await expectAccessible(page);
  await page.goto('/app/intake/new');
  await expect(page.getByRole('radio', { name: 'Phone' })).toBeVisible();
  await expectAccessible(page);
});

for (const step of [
  'received',
  'people',
  'relationships',
  'happened',
  'screening',
  'contacts',
  'documents',
  'history',
  'review',
]) {
  test(`guided intake step "${step}"`, async ({ page }) => {
    await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=${step}`);
    // Increment 199: below 1280px the rail starts collapsed; open it to check what it shows.
    await showRail(page, 'Report at a glance');
    await expect(page.getByRole('heading', { name: 'Ready to submit' })).toBeVisible();
    await expectAccessible(page);
  });
}

test('CPS-040: the worker deletes their own draft intake after confirming; others see no Delete', async ({
  page,
}) => {
  const at = `/app/intake/reports/${REPORT_DRAFT.id}`;
  await page.goto(at);
  await expect(page.getByRole('heading', { name: 'New report' })).toBeVisible();
  // Someone else's draft (the session user is not its intake worker): no Delete draft.
  await expect(page.getByRole('button', { name: /Delete draft/ })).toHaveCount(0);

  await page.route('**/api/v1/platform/session', (r) =>
    r.fulfill({ json: { ...SESSION, userId: REPORT_DRAFT.screenerId } }),
  );
  const deleted: (string | undefined)[] = [];
  await page.route(`**/api/v1/intake/reports/${REPORT_DRAFT.id}`, (r) => {
    if (r.request().method() !== 'DELETE') return r.fallback();
    deleted.push(r.request().headers()['if-match']);
    return r.fulfill({ status: 200, json: {} });
  });
  await page.goto(at);
  await page.getByRole('button', { name: /Delete draft/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this draft intake?' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(REPORT_DRAFT.reportNumber);
  await expect(dialog).toContainText('audit log');
  await expectAccessible(page);
  // Cancel keeps the draft.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(deleted).toEqual([]);
  await page.getByRole('button', { name: /Delete draft/ }).click();
  await dialog.getByRole('button', { name: 'Delete draft' }).click();
  await expect(page).toHaveURL(/\/app\/intake$/);
  expect(deleted).toEqual([String(REPORT_DRAFT.version)]);
});

test('SDM tool: mandatory questions, the allegation group open, overrides and the worker request', async ({
  page,
}) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=screening`);
  await expect(page.getByRole('heading', { name: 'Screening tool questions' })).toBeVisible();
  await expect(page.getByText('3 mandatory question(s) to answer')).toBeVisible();
  await expect(page.getByText('From your allegations')).toBeVisible();
  await expect(page.getByLabel('Non-accidental physical injury')).toBeVisible();
  // Increment 86: the allegation's sub-type starts marked; overrides and CPS response type have their own headings.
  await expect(page.getByLabel('Injury that appears suspicious')).toBeChecked();
  await expect(page.getByRole('heading', { name: 'Overrides' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'CPS response type' })).toBeVisible();
  // Follow-up questions appear only when they apply.
  await expect(page.getByLabel('Placement setting (required)')).toHaveCount(0);
  await page
    .getByRole('group', { name: 'Provider-involved maltreatment (required)' })
    .getByLabel('Yes')
    .check();
  await expect(page.getByLabel('Placement setting (required)')).toBeVisible();
  // Increment 144: the override is a radio; its reasons open under it.
  await page.getByRole('radio', { name: /^Screen out: One or more/ }).check();
  await page.getByLabel('Other screen-out reason (specify)').check();
  await expect(page.getByLabel('Specify the reason (required)')).toBeVisible();
  await expectAccessible(page);
  // Increment 97: screen-in override reasons from the admin list; Other asks for the reason
  // (increment 144: only once no maltreatment item is marked).
  await page.getByLabel('Injury that appears suspicious').uncheck();
  await page.getByRole('radio', { name: /^Screen in: No maltreatment/ }).check();
  await page.getByLabel('Court order for an investigation').check();
  await page.getByLabel('Other (specify)').check();
  await expect(page.getByLabel('Specify the reason (required)')).toHaveCount(1);
  await expectAccessible(page);
});

test('allegations: the sub-type list follows the maltreatment type', async ({ page }) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=happened`);
  await expect(page.getByText('(Injury that appears suspicious)')).toBeVisible();
  await expect(page.getByLabel('Sub-type')).toHaveCount(0);
  await page.getByLabel('Maltreatment type').selectOption('physical-abuse');
  await expect(page.getByLabel('Sub-type')).toBeVisible();
  await expect(page.getByRole('option', { name: 'Non-accidental physical injury' })).toBeAttached();
  // CPS-037: the type alone is not enough; the missing details are named and flagged.
  await page.getByRole('button', { name: 'Add allegation' }).click();
  const alert = page.getByText(/Fill in: Sub-type, Incident date, Alleged victim, Alleged maltreator/);
  await expect(alert).toBeVisible();
  await expect(page.getByLabel('Sub-type')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('Sub-type')).toBeFocused();
  // CPS-038: each allegation has its own incident location and address.
  await expect(page.getByLabel('Incident location for this allegation')).toBeVisible();
  await expect(page.getByLabel('Incident address for this allegation')).toBeVisible();
  await expectAccessible(page);
});

test('reporter details: role and name unless the reporter is unknown; acknowledgement letter on by default', async ({
  page,
}) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=received`);
  await expect(page.getByLabel('Role (required)')).toBeVisible();
  await expect(page.getByLabel('Send an acknowledgement letter')).toBeChecked();
  await expect(page.getByLabel(/Restricted intake/)).toBeVisible();
  await page.getByLabel('Unknown reporter').check();
  await expect(page.getByLabel('Role (required)')).toHaveCount(0);
  await expectAccessible(page);
});

test('people: head of household on each person', async ({ page }) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=people`);
  await expect(page.getByRole('checkbox', { name: /Head of household/ }).first()).toBeVisible();
  await expectAccessible(page);
});

test('person finder lists ranked matches', async ({ page }) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=people`);
  await page.getByLabel('Family name (required)').fill('Testcase');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByText('fit 92')).toBeVisible();
  await expectAccessible(page);
});

test('supervisor screening decision', async ({ page }) => {
  await page.goto(`/app/intake/reports/${REPORT_PENDING.id}`);
  await expect(page.getByRole('heading', { name: 'Screening decision' })).toBeVisible();
  // Increment 145: the case is assigned in the Assign Case dialog after approval (assign-case-a11y).
  await expect(page.getByLabel('Pathway')).toBeVisible();
  // Increment 85: the SDM recommendation, the worker's request and the tool read-only.
  await expect(page.getByText('Screening tool recommendation:')).toBeVisible();
  await expect(page.getByText('Request a faster response').first()).toBeVisible();
  // Increment 137: the tool is its own section of the report.
  await page.getByRole('tab', { name: 'Screening tool' }).click();
  await expect(page.getByRole('heading', { name: 'Screening tool questions' })).toBeVisible();
  await expectAccessible(page);
});

test('approval queue', async ({ page }) => {
  await page.goto('/app/work/approvals');
  await expect(page.getByRole('button', { name: /Decide Screening decision/ })).toBeVisible();
  await expectAccessible(page);
  // Increment 94 (CJAMS inbox): tabs by group, the assigned-supervisor filter and the history.
  await page.getByRole('tab', { name: /Assessments pending approval/ }).click();
  await expect(page.getByRole('button', { name: /Approve Safety assessment/ })).toBeVisible();
  // Increment 156 (CJAMS ASSESSMENTS PENDING APPROVAL): TYPE and SUB TYPE (the template).
  await expect(page.getByRole('cell', { name: /^(Sub type: )?Safety assessment$/ })).toBeVisible();
  await page.getByLabel('Show items assigned to').selectOption('me');
  await expect(page.getByRole('button', { name: /Approve Safety assessment/ })).toBeVisible();
  await page.getByRole('tab', { name: /Cases pending approval/ }).click();
  await expect(page.getByRole('button', { name: /Decide Screening decision/ })).toHaveCount(0);
  await page.getByLabel('Show items assigned to').selectOption('');
  await page.getByRole('tab', { name: 'All approval records' }).click();
  await expect(page.getByRole('cell', { name: 'Service agreement submitted' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Approved' })).toBeVisible();
  await expectAccessible(page);
});

test('investigation list', async ({ page }) => {
  await page.goto('/app/investigation');
  // Increment 253: the rail's Recent activity links the same case, so look in the grid's first link.
  await expect(page.getByRole('link', { name: 'CPS-26-00001' }).first()).toBeVisible();
  await expectAccessible(page);
});

for (const tab of [
  'Contacts and visits',
  'Maltreatment allegation',
  'Assessments',
  'Allegations and findings',
  'Supervisor requests',
  'Completion',
  'Household',
  'History',
  'Appeal',
]) {
  test(`case 360, section "${tab}"`, async ({ page }) => {
    await page.goto(`/app/investigation/cases/${CASE.id}`);
    // Increment 199: below 1280px the rail starts collapsed; open it to check what it shows.
    await showRail(page, 'Case at a glance');
    await expect(page.getByRole('heading', { name: 'What is due' })).toBeVisible();
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute('aria-selected', 'true');
    await expectAccessible(page);
  });
}

test('program assignments: who is active on the case, with move and end (increment 88)', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  // Increment 127: people, relationships and program assignments are on the Household tab.
  await page.getByRole('tab', { name: 'Household', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Program assignments' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Move Avery Testcase' })).toBeVisible();
  await expectAccessible(page);
  // Increment 99: someone found during the investigation joins the case.
  await page.getByRole('button', { name: 'Add a person' }).click();
  await page.getByLabel('Family name (required)').fill('Testcase');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('button', { name: /^Use/ }).first().click();
  await expect(page.getByRole('group', { name: /Roles/ })).toBeVisible();
  await expectAccessible(page);
});

test('contact note: purposes, location, start and end, subjects (increment 89)', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Contacts and visits' }).click();
  // Increment 150: Add Notes opens from the Actions menu.
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Add notes' }).click();
  await expect(page.getByRole('group', { name: /Contact purpose/ })).toBeVisible();
  await expect(page.getByLabel(/Contact location/)).toBeVisible();
  await expect(page.getByRole('group', { name: /Who is the subject of the contact\?/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Maltreatment allegation' }).click();
  await page.getByText('Record maltreatment').first().click();
  await expect(page.getByLabel('Time of incident').first()).toBeVisible();
  await expectAccessible(page);
});

test('confirm persons, disposition and supervisor at completion (increment 90)', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  // Increment 199: below 1280px the rail starts collapsed; open it to check what it shows.
  await showRail(page, 'Case at a glance');
  // CW-ASMT-006: the rail shows where each person stands; they are confirmed in Overview > Household.
  await expect(page.getByText('Not confirmed yet').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Household', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Confirm / }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Completion' }).click();
  await expect(page.getByLabel('Disposition')).toBeVisible();
  await expect(page.getByLabel('Goes to supervisor')).toBeVisible();
  await expectAccessible(page);
});

test('assessment templates with due dates; SAFE-C and MFIRA are offered (increment 91)', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await expect(page.getByRole('table', { name: 'Assessment Template' })).toBeVisible();
  // Increment 147: Choose… and the four templates.
  await expect(page.getByLabel('Instrument').locator('option')).toHaveCount(5);
  await expectAccessible(page);
});

test('case 360 highlights the overdue face-to-face contact', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  // Increment 199: below 1280px the rail starts collapsed; open it to check what it shows.
  await showRail(page, 'Case at a glance');
  await expect(page.getByText(/h overdue/).first()).toBeVisible();
  // Increment 127: the timeline is on the History tab.
  await page.getByRole('tab', { name: 'History' }).click();
  await expect(page.getByText('Report received').first()).toBeVisible();
});

for (const tab of [
  'Contacts and visits',
  'Maltreatment allegation',
  'Assessments',
  'AR summary',
  'Supervisor requests',
  'Completion',
]) {
  test(`family assessment (CPS-AR), section "${tab}"`, async ({ page }) => {
    await page.goto(`/app/investigation/cases/${AR_CASE.id}`);
    await expect(page.getByText('Family assessment', { exact: true }).first()).toBeVisible();
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute('aria-selected', 'true');
    await expectAccessible(page);
  });
}

test('family assessment shows only the sections its workflow uses', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${AR_CASE.id}`);
  await expect(page.getByRole('tab', { name: 'AR summary' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Allegations and findings' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Appeal' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'AR summary' }).click();
  await expect(page.getByLabel(/Why the report was referred to AR/)).toHaveValue('SYN neglect, low risk.');
  await page.getByRole('tab', { name: 'Completion' }).click();
  await expect(page.getByRole('tabpanel').getByText('Safety 1 of 2; risk approved')).toBeVisible();
});

test('case list shows the case type', async ({ page }) => {
  await page.goto('/app/investigation');
  await expect(page.getByRole('cell', { name: 'Family assessment' })).toBeVisible();
  await expectAccessible(page);
});

for (const tab of ['Contacts and visits', 'Assessments', 'Closure checklist', 'Completion']) {
  test(`risk of harm service case, section "${tab}"`, async ({ page }) => {
    await page.goto(`/app/investigation/cases/${ROH_CASE.id}`);
    await expect(page.getByText('Risk of harm service case', { exact: true }).first()).toBeVisible();
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute('aria-selected', 'true');
    await expectAccessible(page);
  });
}

test('the stage path follows the case workflow', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${ROH_CASE.id}`);
  await expect(page.getByText('Closure requested').first()).toBeVisible();
  await expect(page.getByText('Appeal decided')).toHaveCount(0);
});

test('retention review lists closed records due or held', async ({ page }) => {
  await page.goto('/app/investigation');
  await page.getByRole('tab', { name: 'Retention review' }).click();
  await expect(page.getByRole('cell', { name: 'Due for expungement' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Held by later report IR-26-00009' })).toBeVisible();
  await expectAccessible(page);
});

test('a due record offers the retention expungement; a held one explains the hold', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${RETENTION_DUE.id}`);
  await expect(page.getByRole('heading', { name: 'Retention review' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Record expungement \(retention period ended\)/ }),
  ).toBeDisabled();
  await expectAccessible(page);
  await page.goto(`/app/investigation/cases/${RETENTION_HELD.id}`);
  await expect(page.getByText('Held by a later report')).toBeVisible();
  await expect(page.getByRole('button', { name: /Record expungement/ })).toHaveCount(0);
  await expectAccessible(page);
});

test('the intake: Contact details header and CJAMS tabs; names open the person profile (increment 113)', async ({
  page,
}) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=people`);
  const details = page.getByRole('region', { name: 'Contact details' });
  await expect(details.getByText('Intake number')).toBeVisible();
  await expect(details.getByText('Unrestricted')).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Intake sections' }).getByRole('tab')).toHaveText([
    /Report details/,
    /Persons involved/,
    /Relationships/,
    /Allegations/,
    /Screening tool/,
    /Contacts/,
    /Documents/,
    /History clearance/,
    /Decision/,
    /History$/,
  ]);
  await page.getByRole('tab', { name: 'Documents' }).click();
  await expect(page.getByRole('heading', { name: '7. Documents' })).toBeVisible();
  await page.getByRole('tab', { name: 'Persons involved' }).click();
  await expect(page.locator('#intake-panel').getByRole('link').first()).toHaveAttribute(
    'href',
    /\/app\/persons\//,
  );
  await expectAccessible(page);
});

test('the Relationship tab: what each person is to the chosen one, both ways (increment 114)', async ({
  page,
}) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=relationships`);
  await expect(page.getByText('Showing relationships with')).toContainText('Avery');
  // CPS-007: every person side by side in one grid, each cell what the row person is to the column one.
  const grid = page.getByRole('region', { name: 'All persons involved' });
  await expect(grid.getByRole('cell', { name: 'Parent', exact: true })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Daughter', exact: true })).toBeVisible();
  const cards = page.locator('ccwis-relationships');
  await expect(cards.getByText('Parent', { exact: true })).toBeVisible();
  // CPS-036: whose caregiver, and the relationship read both ways in words, so the direction is plain.
  await expect(cards.getByText(/^Caregiver of Avery/)).toBeVisible();
  await expect(cards.getByText(/Jordan .* is the parent of Avery/)).toBeVisible();
  await page.getByRole('radio', { name: /Jordan/ }).check();
  await expect(cards.getByText('Daughter', { exact: true })).toBeVisible();
  await expect(cards.getByText(/Cared for by Jordan/)).toBeVisible();
  await page.getByRole('button', { name: /Edit what Avery/ }).click();
  await expect(page.getByLabel(/Avery .* is the … of Jordan/)).toBeVisible();
  await expectAccessible(page);
});

test('the intake section menu is a vertical list on the left by default (increment 116)', async ({
  page,
}) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=people`);
  const menu = page.getByRole('tablist', { name: 'Intake sections' });
  await expect(menu).toHaveAttribute('aria-orientation', 'vertical');
  await page.getByRole('tab', { name: /Persons involved/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('tab', { name: /Relationships/ })).toHaveAttribute('aria-selected', 'true');
  await expectAccessible(page);
});

test('supervisor review: the submitted assessment answers; pathway change to another pathway (increment 117)', async ({
  page,
}) => {
  await page.goto('/app/investigation/cases/' + CASE.id);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  // Increment 147: View on the assessment grid opens its record, answers and history.
  await page.getByRole('button', { name: /^View/ }).first().click();
  await expect(page.getByRole('table', { name: 'History' })).toBeVisible();
  await page.getByRole('tab', { name: 'Supervisor requests' }).click();
  await page.getByLabel('Request', { exact: true }).selectOption('pathway-change');
  const to = page.getByLabel(/Change to/);
  await expect(to.locator('option')).toHaveCount(2);
  await expectAccessible(page);
});

test('assignments: who was assigned, from when to when (increment 120)', async ({ page }) => {
  await page.goto('/app/investigation/cases/' + CASE.id);
  // Increment 152: the CJAMS ASSIGNMENTS tab (was on History since increment 127).
  await page.getByRole('tab', { name: 'Assignments', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Assignments' });
  await expect(panel.getByRole('rowheader', { name: 'SYN Case Supervisor' })).toBeVisible();
  await panel.getByRole('button', { name: 'View the assignment of SYN Case Worker' }).click();
  await expect(panel.getByText('Current')).toBeVisible();
  await expectAccessible(page);
});
