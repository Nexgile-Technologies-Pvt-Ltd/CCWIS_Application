import { expect, type Page, test } from '@playwright/test';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 201: the one assessment lifecycle on the service case (parity with the CPS case) — the
 * instance grid with view, continue, delete a draft and copy (A-8); the record with print and
 * download (A-5) and the supervisor's review with signature (A-10); one status vocabulary (A-7); the
 * catalogue expanding to instances and gated by program assignment (A-2, A-3); completed on save
 * (A-4); the documents checklist (A-18); `?assessment=<id>` opens the instance (A-13). Desktop and
 * the tablet projects. Synthetic data only.
 */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const ID = {
  draft: '0199c000-0000-7000-8000-000000020101',
  review: '0199c000-0000-7000-8000-000000020102',
  approved: '0199c000-0000-7000-8000-000000020103',
};
const record = (id: string, template: string, status: string, extra: object = {}) => ({
  id,
  version: 1,
  template,
  childPersonId: null,
  childPersonIds: [],
  result: null,
  status,
  dueOn: null,
  submittedAt: status === 'draft' ? null : iso(-2),
  decisionNote: null,
  formKey: `assessment.${template}`,
  answers: { completedOn: iso(-3).slice(0, 10), summary: 'SYN: the agency form was completed.' },
  createdAt: iso(-3),
  createdBy: 'syn-user-0009',
  createdByName: 'SYN Other Worker',
  updatedAt: iso(-1),
  updatedByName: 'SYN Other Worker',
  history: [{ at: iso(-2), by: 'SYN Other Worker', status: 'submitted' }],
  documentIds: [],
  ...extra,
});
const template = (key: string, extra: object = {}) => ({
  template: key,
  form: `assessment.${key}`,
  perChild: false,
  dueDays: 0,
  legacy: false,
  offered: true,
  count: 0,
  lastStatus: null,
  documents: [],
  ...extra,
});
const CASE = {
  ...SERVICE_CASE_OPEN,
  assessments: {
    templates: [
      template('home-health-report', {
        count: 2,
        lastStatus: 'submitted',
        documents: [
          {
            document: 'completed-form',
            label: 'Completed agency form',
            category: 'case-records',
            required: false,
          },
        ],
      }),
      template('ready-by-21-exit-survey', { noApproval: true }),
      template('sila', { count: 1, lastStatus: 'draft' }),
      template('safe-c-ohp', { offered: false, programAreas: ['out-of-home'] }),
      template('dv-lethality-legacy', { legacy: true, count: 0 }),
    ],
    items: [
      record(ID.draft, 'sila', 'draft'),
      record(ID.review, 'home-health-report', 'submitted'),
      record(ID.approved, 'home-health-report', 'approved', {
        decidedAt: iso(-1),
        decidedByName: 'SYN Case Supervisor',
        reviewedOn: iso(-1).slice(0, 10),
      }),
    ],
    due: [],
  },
};
const LABELS = [
  { key: 'home-health-report', label: 'Home Health Report' },
  { key: 'ready-by-21-exit-survey', label: 'Transition to Adulthood Exit Survey' },
  { key: 'sila', label: 'Supervised Independent Living Arrangement' },
  { key: 'safe-c-ohp', label: 'Safety Assessment: Out-of-Home Placement' },
  { key: 'dv-lethality-legacy', label: 'Domestic Violence Lethality Screen (Legacy)' },
];
const FORM = (key: string) => ({
  key,
  version: 2,
  definition: {
    key,
    version: 2,
    sections: [
      {
        key: 'form',
        label: 'Agency form',
        fields: [
          { key: 'completedOn', label: 'Date Completed', type: 'date', required: true },
          { key: 'summary', label: 'Summary', type: 'textarea', required: true, maxLength: 4000 },
        ],
      },
      {
        key: 'approval',
        label: 'Approval',
        fields: [
          { key: 'caseworkerComments', label: 'Caseworker Comments', type: 'textarea', maxLength: 4000 },
        ],
      },
    ],
  },
});

async function mockLifecycle(page: Page, posts: { path: string; body: unknown }[]): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (method === 'POST' && path.startsWith('/casework/assessments/')) {
      posts.push({ path, body: route.request().postDataJSON() });
      return route.fulfill({ status: 201, json: { id: 'syn-new' } });
    }
    const form = /^\/work\/forms\/(assessment\.[a-z0-9-]+)$/.exec(path)?.[1];
    if (form) return route.fulfill({ json: FORM(form) });
    if (path === '/documents') return route.fulfill({ json: [] });
    if (path === `/casework/cases/${SERVICE_CASE_OPEN.id}`) return route.fulfill({ json: CASE });
    if (path === '/config/code-tables/inhome-assessment-type/values') return route.fulfill({ json: LABELS });
    if (path === '/config/code-tables/program-area/values')
      return route.fulfill({ json: [{ key: 'out-of-home', label: 'Out of Home' }] });
    return route.fallback();
  });
}

test('service case: grid actions, one status vocabulary, the catalogue expands to its instances', async ({
  page,
}) => {
  await mockLifecycle(page, []);
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  const grid = page.getByRole('table', { name: 'Assessments on this case' });
  await expect(grid.getByRole('cell', { name: 'Review' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Approved' })).toBeVisible();
  await expect(grid.getByRole('button', { name: /^Continue Supervised Independent/ })).toBeVisible();
  await expect(
    grid.getByRole('button', { name: /Delete Supervised Independent Living Arrangement draft/ }),
  ).toBeVisible();
  await expect(grid.getByRole('button', { name: /Copy Home Health Report to a new draft/ })).toHaveCount(2);
  const catalogue = page.getByRole('table', { name: 'Assessment Template' });
  await expect(catalogue.getByRole('row', { name: /Out-of-Home/ })).toContainText(
    'Needs a program assignment: Out of Home',
  );
  await expect(catalogue.getByRole('row', { name: /Exit Survey/ })).toContainText('completed on save');
  await catalogue.getByRole('button', { name: /show the Home Health Report instances/ }).click();
  await expect(
    page.getByRole('list', { name: 'Home Health Report instances' }).getByRole('button'),
  ).toHaveCount(2);
  await expectAccessible(page);
});

test('service case: the record with print and download, and the supervisor review on it', async ({
  page,
}) => {
  const posts: { path: string; body: unknown }[] = [];
  await mockLifecycle(page, posts);
  // A-13: the approval inbox links straight to the instance.
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}?assessment=${ID.review}`);
  await expect(page.getByRole('button', { name: /Print or download Home Health Report/ })).toBeVisible({
    timeout: 20_000,
  });
  // Increment 223: Download saves the server-generated PDF under the name the API gives it.
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download file Home Health Report/ }).click();
  expect((await saved).suggestedFilename()).toBe('SYN-assessment.pdf');
  await expect(page.getByRole('status').filter({ hasText: 'Downloaded SYN-assessment.pdf.' })).toBeVisible();
  await expect(page.getByText('Assessment Submission Date Time')).toBeVisible();
  // Video 9 (A-7): the History lists the status words on the service case too.
  await expect(page.getByRole('table', { name: 'History' })).toContainText('Review');
  await expect(page.getByRole('table', { name: 'History' })).not.toContainText('submitted');
  // CW-ASMT-011: Hide closes the instance the link opened (not reopened by the link); View opens it.
  await page.getByRole('button', { name: /^Hide Home Health Report/ }).click();
  await expect(page.getByRole('button', { name: /Print or download Home Health Report/ })).toHaveCount(0);
  await page.locator(`#as-row-${ID.review}`).getByRole('button', { name: /^View/ }).click();
  await expect(page.getByRole('button', { name: /Print or download Home Health Report/ })).toBeVisible();
  const review = page.getByRole('form', { name: 'Supervisor review' });
  await review.getByRole('button', { name: 'Submission' }).click();
  await expect(review.getByText('Please select Assessment Status')).toBeVisible();
  await review.getByLabel('Rejected').check();
  await review.getByLabel('Supervisor Comments').fill('SYN: add the visit date.');
  await review.getByRole('button', { name: 'Submission' }).click();
  await expect.poll(() => posts.map((p) => p.path)).toContain(`/casework/assessments/${ID.review}/review`);
  await expectAccessible(page);
});

test('service case: a refused PDF download shows the reason and the page stays usable', async ({ page }) => {
  await mockLifecycle(page, []);
  await page.route('**/api/v1/casework/assessments/*/pdf', (route) =>
    route.fulfill({
      status: 403,
      json: {
        code: 'FORBIDDEN',
        message: 'You cannot read this case.',
        details: [],
        correlationId: 'synthetic-403',
      },
    }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}?assessment=${ID.approved}`);
  const download = page.getByRole('button', { name: /Download file Home Health Report/ });
  await expect(download).toBeVisible({ timeout: 20_000 });
  await download.click();
  await expect(page.getByRole('alert')).toContainText(
    'The PDF could not be downloaded. You cannot read this case.',
  );
  await expect(download).toBeEnabled();
  await expectAccessible(page);
});

test('service case: a no-approval form completes on save; the documents checklist is on the form', async ({
  page,
}) => {
  await mockLifecycle(page, []);
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Assessment to complete').selectOption('ready-by-21-exit-survey');
  await expect(page.getByRole('button', { name: 'Save and complete' })).toBeVisible();
  await expect(page.getByLabel('Send to')).toHaveCount(0);
  await page.getByLabel('Assessment to complete').selectOption('home-health-report');
  const docs = page.getByRole('group', { name: 'Documents' });
  await expect(docs).toContainText('Not attached:');
  await expect(docs.getByRole('button', { name: 'Upload Completed agency form' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send to the supervisor' })).toBeVisible();
  await expectAccessible(page);
});
