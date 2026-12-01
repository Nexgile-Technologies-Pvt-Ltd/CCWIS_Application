import { expect, type Page, test } from '@playwright/test';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 249 (spec part B, B4, B6, B10, B12-B14; Q-A4): the approval inbox's decision dialog
 * and per-type messages. The queue labels of the video ("Removal review", "YTP review"), Reject
 * where the kind names it, one dialog "Please confirm decision : <Approved|Rejected>", a comment
 * required on reject or return, the toasts word for word ("Child removal approved successfully",
 * "YTP approved successfully", the purchase authorization's "Forwarded to funding approval"), and
 * the history in the kind's own word. Zero WCAG 2.2 AA violations. Synthetic data only.
 */
const HOUR = 3_600_000;
const iso = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const wording = (returnLabel: string, returnedWord: string, approvedMessage = '') => ({
  returnLabel,
  returnedWord,
  approvedMessage,
  returnedMessage: '',
});
const columns = (caseNumber: string) => ({
  caseNumber,
  intakeNumber: null,
  headOfHousehold: 'SYN Parent Decision',
  receivedAt: iso(-30),
  serviceType: null,
  serviceSubType: null,
});
const base = {
  version: 1,
  ownSubmission: false,
  group: 'case',
  submittedByName: 'SYN Caseworker One',
  assignedTo: null,
  assignedToMe: false,
  assignedToName: null,
  reference: null,
  subType: null,
  comments: null,
  within: null,
  summary: 'SYN summary',
  submittedAt: iso(-5),
  dueAt: iso(40),
};
const REMOVAL = {
  ...base,
  id: 'SYN-ap-249-removal',
  kind: 'casework.removal',
  event: 'Removal review',
  title: 'Child removal · SVC-26-00249',
  link: '/app/casework/cases/SYN-case-249?tab=removal',
  columns: columns('SVC-26-00249'),
  subjectType: 'casework.removal',
  subjectId: 'SYN-removal-249',
  wording: wording('Reject', 'Rejected', 'Child removal approved successfully'),
};
const YTP = {
  ...base,
  id: 'SYN-ap-249-ytp',
  kind: 'casework.transition-plan',
  event: 'YTP review',
  title: 'Youth transition plan · SVC-26-00249',
  link: '/app/casework/cases/SYN-case-249?tab=services',
  columns: columns('SVC-26-00249'),
  subjectType: 'casework.transition-plan',
  subjectId: 'SYN-ytp-249',
  wording: wording('Return', 'Returned', 'YTP approved successfully'),
};
const PURCHASE = {
  ...base,
  id: 'SYN-ap-249-pa',
  kind: 'finance.purchase-authorization',
  group: 'finance',
  event: 'Purchase authorization',
  title: 'Purchase authorization (case supervisor) · SVC-26-00249',
  link: '/app/finance/cases/SYN-case-249',
  columns: { ...columns('SVC-26-00249'), serviceType: 'Day care', serviceSubType: 'SYN sub type' },
  reference: 'PA-26-02490',
  subjectType: 'finance.purchase-authorization',
  subjectId: 'SYN-pa-249',
  wording: wording('Return', 'Returned'),
};
const HISTORY = [
  {
    ...REMOVAL,
    id: 'SYN-ap-249-old',
    status: 'returned',
    decidedByName: 'SYN Supervisor One',
    decidedAt: iso(-2),
    note: 'SYN: the checklist is incomplete',
  },
];

async function setUp(page: Page) {
  const decisions: { id: string; body: unknown }[] = [];
  await mockApi(page);
  await page.route('**/api/v1/work/approvals', (route) => route.fulfill({ json: [REMOVAL, YTP, PURCHASE] }));
  await page.route('**/api/v1/work/approvals/history', (route) => route.fulfill({ json: HISTORY }));
  await page.route('**/api/v1/work/approvals/*/decide', async (route) => {
    const id = route.request().url().split('/').at(-2)!;
    const body = route.request().postDataJSON() as { decision: string };
    decisions.push({ id, body });
    const toast = id === PURCHASE.id ? { toast: 'Forwarded to funding approval' } : {};
    await route.fulfill({
      status: 201,
      json: { id, status: body.decision === 'approve' ? 'approved' : 'returned', ...toast },
    });
  });
  await page.goto('/app/work/approvals');
  return decisions;
}

const cases = (page: Page) =>
  page.getByRole('tablist', { name: 'Which approvals' }).getByRole('tab', { name: /^Cases pending/ });

test('Reject needs a comment, then "Please confirm decision : Rejected"', async ({ page }) => {
  const decisions = await setUp(page);
  await cases(page).click();
  await expect(page.getByRole('cell', { name: /^(Event description: )?Removal review$/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: /^(Event description: )?YTP review$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: `Return ${YTP.title}` })).toBeVisible();
  await page.getByRole('button', { name: `Reject ${REMOVAL.title}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Please confirm decision : Rejected' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Enter a comment before you choose Reject.')).toBeVisible();
  await expect(dialog.getByLabel(/^Comments/)).toBeFocused();
  expect(decisions).toEqual([]);
  await expectAccessible(page);
  await dialog.getByLabel(/^Comments/).fill('SYN: the checklist is incomplete');
  await dialog.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(decisions).toEqual([
    { id: REMOVAL.id, body: { decision: 'return', note: 'SYN: the checklist is incomplete' } },
  ]);
  await expect(page.getByText(`Rejected: ${REMOVAL.title}`)).toBeVisible();
});

test('approving shows the kind’s toast word for word', async ({ page }) => {
  const decisions = await setUp(page);
  await cases(page).click();
  await page.getByRole('button', { name: `Approve ${REMOVAL.title}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Please confirm decision : Approved' });
  await expect(dialog.getByText('(optional)')).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText('Child removal approved successfully')).toBeVisible();

  await page.getByRole('button', { name: `Approve ${YTP.title}` }).click();
  await page
    .getByRole('dialog', { name: 'Please confirm decision : Approved' })
    .getByRole('button', { name: 'Approve', exact: true })
    .click();
  await expect(page.getByText('YTP approved successfully')).toBeVisible();
  expect(decisions.map((d) => d.id)).toEqual([REMOVAL.id, YTP.id]);
});

test('a purchase authorization: B13 columns, then "Forwarded to funding approval"', async ({ page }) => {
  await setUp(page);
  await page
    .getByRole('tablist', { name: 'Which approvals' })
    .getByRole('tab', { name: /^Finance pending approval/ })
    .click();
  await expect(page.getByRole('columnheader', { name: 'Purchase auth ID' })).toBeVisible();
  await expect(page.getByRole('cell', { name: /^(Purchase auth ID: )?PA-26-02490$/ })).toBeVisible();
  await page.getByRole('button', { name: `Approve ${PURCHASE.title}` }).click();
  await page
    .getByRole('dialog', { name: 'Please confirm decision : Approved' })
    .getByRole('button', { name: 'Approve', exact: true })
    .click();
  await expect(page.getByText('Forwarded to funding approval')).toBeVisible();
  await expectAccessible(page);
});

test('All approval records shows the decision in the kind’s word', async ({ page }) => {
  await setUp(page);
  await page
    .getByRole('tablist', { name: 'Which approvals' })
    .getByRole('tab', { name: 'All approval records' })
    .click();
  await expect(page.getByRole('cell', { name: /^(Decision: )?Rejected$/ })).toBeVisible();
  await expectAccessible(page);
});
