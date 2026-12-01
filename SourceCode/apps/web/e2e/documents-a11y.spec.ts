import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { CASE } from './fixtures-cps-ir';
import { RETENTION_HELD } from './fixtures-cps-ar';
import { mockApi } from './mock-api';
import { SESSION } from './fixtures-session';

/**
 * Increment 161: document index fields, versions and legal holds on the CPS case Documents tab
 * (mocked API; the server rules are covered by documents-versions.int.spec.ts). Synthetic data.
 */
const DOC_ID = '0199c000-0000-7000-8000-0000000161d1';
const HELD_ID = '0199c000-0000-7000-8000-0000000161d2';
const FIELDS = [
  { field: 'document-date', label: 'Document date', type: 'date', required: false, codeTable: null },
  {
    field: 'document-type',
    label: 'Document type',
    type: 'code',
    required: false,
    codeTable: 'document-type-case-records',
  },
  { field: 'received-from', label: 'Received from', type: 'text', required: false, codeTable: null },
  {
    field: 'persons',
    label: 'People the document is about',
    type: 'persons',
    required: false,
    codeTable: null,
  },
  { field: 'keywords', label: 'Keywords', type: 'keywords', required: false, codeTable: null },
];
const HOLD = {
  id: '0199c000-0000-7000-8000-0000000161h1',
  version: 0,
  scope: 'document',
  documentId: HELD_ID,
  subjectType: null,
  subjectId: null,
  reason: 'SYN pending litigation',
  placedAt: '2026-10-20T15:00:00.000Z',
};
const DOCS = [
  {
    id: DOC_ID,
    version: 3,
    title: 'SYN school letter',
    categoryKey: 'case-records',
    contentType: 'application/pdf',
    createdAt: '2026-10-21T14:00:00.000Z',
    completed: true,
    scanStatus: 'clean',
    currentVersion: 2,
    indexFields: {
      'document-type': 'letter',
      'document-date': '2026-10-01',
      'received-from': 'SYN Elementary School',
      keywords: ['attendance'],
    },
    holds: [],
  },
  {
    id: HELD_ID,
    version: 1,
    title: 'SYN medical summary',
    categoryKey: 'case-records',
    contentType: 'application/pdf',
    createdAt: '2026-10-18T14:00:00.000Z',
    completed: true,
    scanStatus: 'clean',
    currentVersion: 1,
    indexFields: { 'document-type': 'report' },
    holds: [HOLD],
  },
];
const VERSIONS = [
  {
    number: 2,
    current: true,
    sizeBytes: 2048,
    sha256: 'b'.repeat(64),
    scanStatus: 'clean',
    completed: true,
    uploadedAt: '2026-10-22T14:00:00.000Z',
    uploadedBy: 'SYN Case Worker',
    changeNote: 'SYN corrected date',
  },
  {
    number: 1,
    current: false,
    sizeBytes: 1024,
    sha256: 'a'.repeat(64),
    scanStatus: 'clean',
    completed: true,
    uploadedAt: '2026-10-21T14:00:00.000Z',
    uploadedBy: 'SYN Case Worker',
    changeNote: null,
  },
];
const TYPES = [
  { key: 'letter', label: 'Letter or correspondence' },
  { key: 'report', label: 'Report' },
];

async function mockDocuments(page: Page): Promise<void> {
  await page.route('**/api/v1/platform/session', (r) =>
    r.fulfill({
      json: {
        ...SESSION,
        permissions: {
          ...SESSION.permissions,
          'documents.legal-hold.use': 'use',
          'documents.document.delete': 'use',
        },
      },
    }),
  );
  await page.route('**/api/v1/config/code-tables/document-type-case-records/values', (r) =>
    r.fulfill({ json: TYPES }),
  );
  await page.route('**/api/v1/documents**', (r) => {
    const path = new URL(r.request().url()).pathname.replace('/api/v1', '');
    if (path === '/documents') return r.fulfill({ json: DOCS });
    if (path === '/documents/legal-holds') return r.fulfill({ json: [] });
    if (path === '/documents/index-fields') return r.fulfill({ json: FIELDS });
    if (path.endsWith('/versions')) return r.fulfill({ json: VERSIONS });
    return r.fulfill({
      status: 404,
      json: { code: 'NOT_FOUND', message: 'Not found', details: [], correlationId: 'syn' },
    });
  });
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await mockDocuments(page);
});

test('index fields, filter and legal hold on the documents list', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Documents' }).click();
  await expect(page.locator('strong', { hasText: 'SYN school letter' })).toBeVisible();
  await expect(page.getByText(/Letter or correspondence · dated/)).toBeVisible();
  await expect(page.getByText('On legal hold')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Place a legal hold on all documents' })).toBeDisabled();
  await expectAccessible(page);
  await page.getByLabel('Filter by title, keyword or source').fill('attendance');
  await expect(page.locator('strong', { hasText: 'SYN medical summary' })).toHaveCount(0);
  await page.getByLabel('Filter by title, keyword or source').fill('');
  await page.getByLabel('Document type').selectOption('report');
  await expect(page.locator('strong', { hasText: 'SYN school letter' })).toHaveCount(0);
  await expect(page.locator('strong', { hasText: 'SYN medical summary' })).toBeVisible();
  await expectAccessible(page);
});

test('the upload dialog asks for the category index fields', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Documents' }).click();
  await page.getByRole('button', { name: 'Upload a document' }).click();
  const dialog = page.getByRole('dialog', { name: 'Upload a document' });
  await expect(dialog.getByLabel('Document date')).toBeVisible();
  await expect(dialog.getByLabel('Document type')).toBeVisible();
  await expect(dialog.getByLabel('Keywords')).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'People the document is about' })).toBeVisible();
  await expectAccessible(page);
  // CPS-023: the Document date calendar opens inside the modal dialog and a day can be chosen.
  await dialog.getByLabel('Document date').click();
  const calendar = dialog.getByRole('dialog', { name: 'Choose a date: Document date' });
  await expect(calendar).toBeVisible();
  await calendar.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(calendar).toHaveCount(0);
  await expect(dialog.getByLabel('Document date')).not.toHaveValue('');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('details: versions, index edit and a held document', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Documents' }).click();
  await page.getByRole('button', { name: 'Details of SYN school letter' }).click();
  const details = page.getByRole('dialog', { name: 'SYN school letter' });
  await expect(details.getByRole('cell', { name: '2 (current)' })).toBeVisible();
  await expect(details.getByRole('button', { name: 'Open version 1' })).toBeVisible();
  await expect(details.getByLabel('Received from')).toHaveValue('SYN Elementary School');
  await expect(details.getByRole('button', { name: 'Upload a new version' })).toBeVisible();
  await expect(details.getByRole('button', { name: 'Place a legal hold' })).toBeDisabled();
  await expectAccessible(page);
  await details.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Details of SYN medical summary' }).click();
  const held = page.getByRole('dialog', { name: 'SYN medical summary' });
  await expect(held.getByText(/Reason: SYN pending litigation/)).toBeVisible();
  await expect(held.getByRole('button', { name: 'Upload a new version' })).toHaveCount(0);
  await expect(held.getByRole('button', { name: 'Delete the document' })).toHaveCount(0);
  await expect(held.getByRole('button', { name: 'Release the hold' })).toBeDisabled();
  await expectAccessible(page);
});

test("retention review: a legal hold on the case's documents keeps the record", async ({ page }) => {
  await page.route(`**/api/v1/investigation/cases/${RETENTION_HELD.id}`, (r) =>
    r.fulfill({
      json: { ...RETENTION_HELD, retention: { ...RETENTION_HELD.retention, heldBy: null, legalHold: true } },
    }),
  );
  await page.goto(`/app/investigation/cases/${RETENTION_HELD.id}`);
  await expect(page.getByText('Held by a legal hold')).toBeVisible();
  await expect(page.getByRole('button', { name: /Record expungement/ })).toHaveCount(0);
  await expectAccessible(page);
});
