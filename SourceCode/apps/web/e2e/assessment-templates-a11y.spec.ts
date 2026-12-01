import { expect, type Page, test } from '@playwright/test';
import { CASE } from './fixtures-cps-ir';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 154 (CJAMS "Assessment Template" grid, CPS-IR video v1 @40m38s, in-home video v3
 * @37m42s; Review Checklist v1 @68m12s): ACTION (launch), TITLE, DUE DAYS; legacy rows view only;
 * a placeholder form (date completed, completed by, summary, a case document attached); "Approved
 * CANS-F" shown but not required. Synthetic data only.
 */
const entry = (template: string, dueDays: number, legacy = false) => ({
  template,
  form: `assessment.${template}`,
  category: '',
  dueDays,
  dueOn: null,
  perChild: false,
  result: '',
  legacy,
});
const TEMPLATE_CASE = {
  ...CASE,
  status: 'open',
  assessmentCatalogue: [
    entry('pads', 0),
    entry('home-health-report', 0),
    entry('dv-lethality-legacy', 0, true),
    entry('cans-f', 60),
    { ...entry('safe-c', 10), form: 'cps-ir.safe-c', category: 'safety', perChild: true },
  ],
  prerequisites: [
    ...CASE.prerequisites.map((p) => ({ ...p, met: true })),
    {
      key: 'optional-assessment:cans-f',
      label: 'Approved CANS-F',
      met: false,
      detail: 'None approved',
      optional: true,
    },
  ],
};
const LABELS = [
  { key: 'pads', label: 'Caregiver Substance Use Screening' },
  { key: 'home-health-report', label: 'Home Health Report' },
  { key: 'dv-lethality-legacy', label: 'Domestic Violence Lethality Screen (Legacy)' },
  { key: 'cans-f', label: 'CANS-F' },
  { key: 'safe-c', label: 'Safety Assessment' },
];
const placeholder = (key: string, title: string) => ({
  key,
  version: 1,
  definition: {
    key,
    version: 1,
    sections: [
      {
        key: 'form',
        label: title,
        fields: [
          {
            key: 'about',
            label: 'Agency form',
            type: 'guidance',
            text: 'Your agency supplies this form. Upload the completed form to the case Documents and attach it here, with the date it was completed and a summary.',
          },
          { key: 'completedOn', label: 'Date Completed', type: 'date', required: true },
          {
            key: 'completedBy',
            label: 'Completed By',
            type: 'text',
            prefill: 'user.name',
            readOnly: true,
          },
          { key: 'summary', label: 'Summary', type: 'textarea', required: true, maxLength: 4000 },
          { key: 'attachment', label: 'Attachment', type: 'select', optionsFrom: 'case.documents' },
        ],
      },
    ],
  },
});
const DOCS = [{ id: 'syn-doc-1', title: 'SYN completed agency form', categoryKey: 'case-records' }];

async function mockTemplates(page: Page): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const form = /^\/work\/forms\/(assessment\.[a-z0-9-]+)$/.exec(path)?.[1];
    if (form) return route.fulfill({ json: placeholder(form, 'Home Health Report') });
    if (path === '/documents') return route.fulfill({ json: DOCS });
    if (path === `/investigation/cases/${CASE.id}`) return route.fulfill({ json: TEMPLATE_CASE });
    if (path === '/config/code-tables/assessment-type/values') return route.fulfill({ json: LABELS });
    if (path === '/config/code-tables/inhome-assessment-type/values')
      return route.fulfill({ json: [...LABELS, { key: 'sila', label: 'Supervised Independent Living Arrangement' }] });
    if (path === `/casework/cases/${SERVICE_CASE_OPEN.id}`)
      return route.fulfill({
        json: {
          ...SERVICE_CASE_OPEN,
          assessments: {
            ...SERVICE_CASE_OPEN.assessments,
            templates: [
              ...SERVICE_CASE_OPEN.assessments.templates,
              { template: 'sila', form: 'assessment.sila', perChild: false, dueDays: 0, legacy: false },
              {
                template: 'dv-lethality-legacy',
                form: 'assessment.dv-lethality-legacy',
                perChild: false,
                dueDays: 0,
                legacy: true,
              },
            ],
          },
        },
      });
    return route.fallback();
  });
}

test('CPS case: the Assessment Template grid, a placeholder form, Approved CANS-F', async ({ page }) => {
  await mockTemplates(page);
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  const grid = page.getByRole('table', { name: 'Assessment Template' });
  await expect(grid.getByRole('row', { name: /CANS-F/ })).toContainText('60');
  await expect(grid.getByRole('row', { name: /Legacy/ })).toContainText('View only');
  await expect(grid.getByRole('button', { name: /Domestic Violence/ })).toHaveCount(0);
  // Legacy templates are not offered to start.
  await expect(page.getByLabel('Instrument').locator('option')).toHaveCount(5);
  await grid.getByRole('button', { name: 'Start Home Health Report' }).click();
  await expect(page.getByLabel('Date Completed (required)')).toBeVisible();
  await expect(page.getByLabel('Completed By')).toHaveValue('SYN Admin One');
  await expect(page.getByLabel('Attachment').locator('option')).toContainText(['SYN completed agency form']);
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Completion' }).click();
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText('Approved CANS-F')).toBeVisible();
  await expect(panel.getByText('(not required)')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Request completion' })).toBeEnabled();
  await expectAccessible(page);
});

test('in-home case: the Assessment Template grid without due days, legacy view only', async ({ page }) => {
  await mockTemplates(page);
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  const grid = page.getByRole('table', { name: 'Assessment Template' });
  await expect(grid.getByRole('columnheader', { name: 'Due days' })).toHaveCount(0);
  await expect(grid.getByRole('row', { name: /Legacy/ })).toContainText('View only');
  await grid.getByRole('button', { name: 'Start Supervised Independent Living Arrangement' }).click();
  await expect(page.getByLabel('Summary (required)')).toBeVisible();
  await expectAccessible(page);
});

test('CPS case: a template row expands to its instances, each named by status and date (video 1 f0187)', async ({
  page,
}) => {
  await mockTemplates(page);
  await page.route(`**/api/v1/investigation/cases/${CASE.id}`, (route) =>
    route.fulfill({
      json: {
        ...TEMPLATE_CASE,
        assessmentCatalogue: TEMPLATE_CASE.assessmentCatalogue.map((e) =>
          e.template === 'safe-c' ? { ...e, lastStatus: 'submitted' } : e,
        ),
        assessments: [
          {
            ...CASE.assessments[0],
            id: 'as-safe-c',
            type: 'safe-c',
            status: 'submitted',
            updatedAt: '2026-10-02T15:30:00Z',
          },
        ],
      },
    }),
  );
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  const grid = page.getByRole('table', { name: 'Assessment Template' });
  await grid.getByRole('button', { name: /show the Safety Assessment instances/ }).click();
  const item = page.getByRole('list', { name: 'Safety Assessment instances' }).getByRole('button');
  await expect(item).toHaveCount(1);
  // Before the fix the button read only " · " (no status, no date, an empty accessible name).
  await expect(item).toHaveText(/^\s*\S.* · Oct \d+, \d+:\d{2}/);
  await expectAccessible(page);
});
