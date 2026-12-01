import { expect, test } from '@playwright/test';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 202 (A-12, A-13): the approval inbox's "Assessments pending approval" tab — the
 * 24-hour flag from the rule `work.approval-24h` in words with an icon (time left or overdue), the
 * case number opening the instance itself (`?assessment=<id>`) on both case types, no link where the
 * viewer cannot open the case, the three tabs always there, the WAI-ARIA tab keyboard and the rail's
 * 24-hour figure. Zero WCAG 2.2 AA violations. Synthetic data only.
 */
const HOUR = 3_600_000;
const iso = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const columns = (caseNumber: string) => ({
  caseNumber,
  intakeNumber: 'SYN-INT-26-00202',
  headOfHousehold: 'SYN Parent Inboxflag',
  receivedAt: iso(-72),
  serviceType: null,
  serviceSubType: null,
});
const base = {
  version: 0,
  ownSubmission: false,
  group: 'assessment',
  event: 'Assessment review',
  submittedByName: 'SYN Caseworker One',
  assignedTo: 'syn-user-0002',
  assignedToMe: false,
  assignedToName: 'SYN Supervisor One',
  reference: null,
  comments: null,
};
const ROWS = [
  {
    ...base,
    id: 'ap-202-1',
    kind: 'casework.assessment',
    title: 'Family Risk Assessment · SVC-26-00202',
    summary: 'Result: very-high',
    submittedAt: iso(-6),
    dueAt: iso(42),
    link: '/app/casework/cases/SYN-case-202?assessment=SYN-assessment-1',
    columns: columns('SVC-26-00202'),
    subType: 'Family Risk Assessment',
    comments: 'SYN: please review today.',
    within: { hours: 24, reason: 'High or very high risk level', by: iso(18) },
  },
  {
    ...base,
    id: 'ap-202-2',
    kind: 'investigation.assessment',
    title: 'Safety Assessment · CPS-26-00202',
    summary: 'Result: unsafe',
    submittedAt: iso(-26),
    dueAt: iso(22),
    link: '/app/investigation/cases/SYN-cps-202?assessment=SYN-assessment-2',
    columns: columns('CPS-26-00202'),
    subType: null,
    within: { hours: 24, reason: 'Unsafe safety decision', by: iso(-2) },
  },
  {
    ...base,
    id: 'ap-202-3',
    kind: 'casework.assessment',
    title: 'Home Health Report · SVC-26-00203',
    summary: 'Result: recorded',
    submittedAt: iso(-3),
    dueAt: iso(45),
    // The API gives no link when the viewer cannot open the case.
    link: '',
    columns: columns('SVC-26-00203'),
    subType: 'Home Health Report',
    within: null,
  },
];

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/work/approvals', (route) => route.fulfill({ json: ROWS }));
});

test('the assessments tab: 24-hour flag in words, links to the instance, three tabs always there', async ({
  page,
}) => {
  await page.goto('/app/work/approvals');
  const tabs = page.getByRole('tablist', { name: 'Which approvals' });
  // No case item waits, and the Cases tab is still there (A-12), with All approval records.
  await expect(tabs.getByRole('tab', { name: 'Cases pending approval (0)' })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Assessments pending approval (3)' })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'All approval records' })).toBeVisible();
  // The rail: a 24-hour figure only because the rule flagged rows (tablets start with it collapsed).
  const railToggle = page.locator('.rail-toggle[aria-expanded="false"]');
  if (await railToggle.count()) await railToggle.first().click();
  await expect(page.getByText('Need a 24-hour decision')).toBeVisible();
  await expect(page.getByText('1 overdue')).toBeVisible();
  await expectAccessible(page);

  await tabs.getByRole('tab', { name: /^Assessments pending approval/ }).click();
  for (const h of [
    'Case number',
    'Intake number',
    'Head of household',
    'Submitted by',
    'Submitted date & time',
    'Type',
    'Sub type',
    '24 hour approval',
    'Comments',
  ])
    await expect(page.getByRole('columnheader', { name: h, exact: true }).first()).toBeAttached();
  await expect(
    page.getByRole('cell', { name: /^(24 hour approval: )?Yes, 1[78] h( \d+ min)? left: High/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('cell', {
      name: /^(24 hour approval: )?Yes, overdue by (1 h \d+ min|2 h( \d+ min)?): Unsafe safety decision$/,
    }),
  ).toBeVisible();
  await expect(page.getByRole('cell', { name: /^(24 hour approval: )?No$/ })).toBeVisible();

  // A-13: the case number opens the instance on its case, on both case types.
  await expect(page.getByRole('link', { name: 'SVC-26-00202' })).toHaveAttribute(
    'href',
    '/app/casework/cases/SYN-case-202?assessment=SYN-assessment-1',
  );
  await expect(page.getByRole('link', { name: 'CPS-26-00202' })).toHaveAttribute(
    'href',
    '/app/investigation/cases/SYN-cps-202?assessment=SYN-assessment-2',
  );
  await expect(page.getByRole('link', { name: 'SVC-26-00203' })).toHaveCount(0);
  await expect(page.getByRole('cell', { name: /^(Case number: )?SVC-26-00203$/ })).toBeVisible();
  // The supervisor filter and the search stay; the live walks' names are kept.
  await expect(page.getByLabel('Show items assigned to')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search Approvals' }).fill('CPS-26-00202');
  await expect(page.getByRole('button', { name: 'Approve Safety Assessment · CPS-26-00202' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Approve Family Risk/ })).toHaveCount(0);
  await expectAccessible(page);
});

test('the inbox tabs follow the WAI-ARIA keyboard: arrows, Home and End, one tab stop', async ({ page }) => {
  await page.goto('/app/work/approvals');
  const tabs = page.getByRole('tablist', { name: 'Which approvals' });
  const all = tabs.getByRole('tab', { name: /^All pending/ });
  await expect(all).toHaveAttribute('tabindex', '0');
  await expect(tabs.getByRole('tab', { name: /^Cases pending/ })).toHaveAttribute('tabindex', '-1');
  await all.focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: /^Cases pending/ })).toBeFocused();
  await expect(tabs.getByRole('tab', { name: /^Cases pending/ })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(tabs.getByRole('tab', { name: 'All approval records' })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(all).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.getByRole('tab', { name: 'All approval records' })).toBeFocused();
  await expectAccessible(page);
});
