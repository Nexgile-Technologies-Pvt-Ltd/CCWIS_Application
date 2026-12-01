import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSONS } from './fixtures-cps-ir';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';
import { pickSection } from './sub-sections';

/**
 * Increment 239 (OOH-45, OOH-46; part B, B11 case plan sections; B15): the Case Plan tab. Create
 * case plan version with the time frame and the "pulls from the whole case record" notice; the
 * versions grid; the sub-tabs (Social History, Permanency Progress, Service Plan, Legacy YTP,
 * Youth Transition Plan, Case Plan Questions) in a vertical section menu; the info button on every
 * field with its data source or "User input"; Save and the paper-plane button; the supervisor's
 * Approve / Return. Zero WCAG 2.2 AA violations at every configured width. Synthetic data only.
 */
const QUESTIONS = [
  "Describe the child's current needs and strengths.",
  "Describe the child's adjustment to the placement and how the placement meets the child's needs.",
  'List the services to facilitate permanency, with the dates they were offered or provided.',
  "Describe the parents' relationship with the child, including visits and other contacts.",
  "Describe the services offered to the parents and the parents' progress.",
  "Describe the services offered to the provider to meet the child's needs.",
  'List mandates of court order',
  "Describe the child's legal information: custody, court status and the next hearing.",
  "Describe the child's health and education needs and the services that meet them.",
  'Describe the steps to reach the permanency goal and the expected date of permanency.',
];
const field = (
  f: string,
  label: string,
  sourceLabel: string,
  status = 'ok',
  text: string | null = null,
  items: unknown[] = [],
) => ({ field: f, label, source: 'x', sourceLabel, status, text, items });

const SECTIONS = {
  'social-history': [
    field(
      'recordedOn',
      'Social history recorded on',
      "Social history: the date of the child's current record",
      'ok',
      '2026-09-20',
    ),
    field(
      'placement',
      'What happened to necessitate placement',
      'Social history: Necessitate Placement',
      'ok',
      'SYN: the child was found alone at home.',
    ),
    field('familyHistory', 'Family history', 'Social history: Family History', 'empty'),
  ],
  'permanency-progress': [
    field(
      'currentPlacement',
      'Current placement',
      'Removal and placement: the current placement',
      'ok',
      null,
      [
        {
          label: 'SYN Birch Family Home',
          on: '2026-09-02',
          until: null,
          detail: 'Foster family home',
          recordId: 'p1',
        },
      ],
    ),
    field('legalCustody', 'Legal custody', 'Court: the current legal custody', 'no-access'),
    field(
      'assessments',
      'Assessments',
      'Assessments: approved or completed assessments about the child',
      'ok',
      null,
      [
        { label: 'CANS', on: '2026-10-10', until: null, detail: null, recordId: 'a1' },
        { label: 'Out-of-home safety', on: '2026-09-03', until: null, detail: null, recordId: 'a2' },
      ],
    ),
    field(
      'primaryGoal',
      'Primary permanency plan',
      "Permanency: the child's current permanency plan",
      'ok',
      'Reunification',
    ),
  ],
  'service-plan': [
    field('servicePlan', 'Approved service plan', 'Service plan: the latest approved version', 'empty'),
  ],
  'legacy-ytp': [
    field(
      'legacy',
      'Legacy youth transition plan',
      'No record: the product keeps no earlier youth transition plan format',
      'ok',
      'There is no legacy youth transition plan for this child.',
    ),
  ],
  'youth-transition-plan': [
    field(
      'transitionPlan',
      'Approved youth transition plan',
      'Services: the latest approved youth transition plan',
      'not-applicable',
    ),
  ],
};

const version = (over: Record<string, unknown>) => ({
  id: 'SYN-cp-1',
  version: 2,
  versionNo: 1,
  childPersonId: PERSONS.child.id,
  childName: 'Avery Testcase',
  timeFrame: '0-60-days',
  timeFrameLabel: '0–60 days',
  periodFrom: '2026-09-01',
  periodTo: '2026-10-31',
  status: 'draft',
  statusLabel: 'Draft',
  editable: true,
  answers: { q7: 'SYN: weekly supervised visits ordered.' },
  formVersion: 1,
  sections: SECTIONS,
  snapshotOn: '2026-11-05',
  childAge: 8,
  submittedByName: null,
  submittedOn: null,
  decidedByName: null,
  decidedOn: null,
  decisionNote: null,
  reviewDueOn: null,
  reviewStatus: null,
  checks: [
    { key: 'child-in-care', label: 'The child is in out-of-home care', met: true, detail: 'In care' },
    {
      key: 'questions-answered',
      label: 'Every numbered question is answered',
      met: false,
      detail: '9 questions not answered',
    },
  ],
  approval: null,
  ...over,
});

const view = (versions: unknown[]) => ({
  today: '2026-11-05',
  timeFrames: [
    { frame: '0-60-days', label: '0–60 days', order: 1, fromDay: 0, toDay: 60 },
    { frame: '61-days-6-months', label: '61 days – 6 months', order: 2, fromDay: 61, toDay: 182 },
    { frame: '6-12-months', label: '6–12 months', order: 3, fromDay: 183, toDay: 365 },
  ],
  sections: [
    { key: 'social-history', label: 'Social History' },
    { key: 'permanency-progress', label: 'Permanency Progress' },
    { key: 'service-plan', label: 'Service Plan' },
    { key: 'legacy-ytp', label: 'Legacy YTP' },
    { key: 'youth-transition-plan', label: 'Youth Transition Plan' },
    { key: 'questions', label: 'Case Plan Questions' },
  ],
  questions: {
    key: 'casework.case-plan-questions',
    version: 1,
    sections: [
      {
        key: 'questions',
        label: 'Case plan questions',
        fields: QUESTIONS.map((q, i) => ({
          key: `q${i + 1}`,
          label: `${i + 1}. ${q}`,
          type: 'textarea',
          required: true,
          maxLength: 8000,
        })),
      },
    ],
  },
  children: [{ personId: PERSONS.child.id, name: 'Avery Testcase', inCare: true, removalOn: '2026-09-01' }],
  versions,
});

async function casePlanApi(page: Page, versions: unknown[]) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  await mockApi(page);
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}/case-plans`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: view(versions) })
      : (calls.push({ method: 'POST', path: 'create', body: route.request().postDataJSON() }),
        route.fulfill({ status: 201, json: { id: 'SYN-cp-new' } })),
  );
  await page.route('**/api/v1/casework/case-plans/**', (route) => {
    calls.push({
      method: route.request().method(),
      path: new URL(route.request().url()).pathname,
      body: route.request().postDataJSON(),
    });
    return route.fulfill({ status: route.request().method() === 'PUT' ? 200 : 201, json: {} });
  });
  await page.route('**/api/v1/work/approvals/*/decide', (route) => {
    calls.push({
      method: 'POST',
      path: new URL(route.request().url()).pathname,
      body: route.request().postDataJSON(),
    });
    return route.fulfill({ status: 201, json: {} });
  });
  return calls;
}

async function openCasePlan(page: Page) {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await pickSection(page, 'tab', { name: 'Case plan' });
  await expect(page.getByRole('heading', { name: 'Case plan', level: 2 })).toBeVisible();
}

test('Create case plan version: time frame, the whole-case-record notice, then a Draft', async ({ page }) => {
  const calls = await casePlanApi(page, []);
  await openCasePlan(page);
  await expect(page.getByText('No case plan for this child yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Create case plan version' }).click();
  const form = page.getByRole('group', { name: 'Create case plan version' });
  const frame = form.getByLabel(/^Time frame/);
  await expect(frame.getByRole('option')).toHaveText(['0–60 days', '61 days – 6 months', '6–12 months']);
  await frame.selectOption({ label: '0–60 days' });
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create case plan version' });
  await expect(dialog.getByText(/pulls information from the whole case record/)).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Yes, create' }).click();
  await expect
    .poll(() => calls.find((c) => c.path === 'create')?.body)
    .toEqual({ childPersonId: PERSONS.child.id, timeFrame: '0-60-days' });
});

test('the sub-tabs, the info button on every field, Save and the paper-plane button', async ({ page }) => {
  const calls = await casePlanApi(page, [version({})]);
  await openCasePlan(page);
  const grid = page.getByRole('table', { name: 'Case plan versions' });
  for (const name of ['Version', 'Time frame', 'Period', 'Status', 'Approved', 'Review due', 'Action'])
    await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(grid.getByText('Draft')).toBeVisible();
  const menu = page.getByRole('tablist', { name: 'Case plan sections' });
  for (const name of [
    'Social History',
    'Permanency Progress',
    'Service Plan',
    'Legacy YTP',
    'Youth Transition Plan',
    'Case Plan Questions',
  ])
    await expect(menu.getByRole('tab', { name, includeHidden: true })).toHaveCount(1);
  // Social History (automatic): the info button names the source.
  await expect(page.getByText('SYN: the child was found alone at home.')).toBeVisible();
  const info = page.getByRole('button', { name: 'Data source: What happened to necessitate placement' });
  await info.click();
  await expect(info).toHaveAttribute('aria-expanded', 'true');
  await expect(
    page.getByRole('status').filter({ hasText: 'Social history: Necessitate Placement' }),
  ).toBeVisible();
  await expectAccessible(page);
  // Permanency Progress: placement, assessments and the permanency plan.
  await pickSection(menu, 'tab', { name: 'Permanency Progress' });
  await expect(page.getByText(/SYN Birch Family Home/)).toBeVisible();
  await expect(page.getByText('You do not have access to this information.')).toBeVisible();
  await expect(page.getByText('Reunification')).toBeVisible();
  await expectAccessible(page);
  // The numbered questions are user input.
  await pickSection(menu, 'tab', { name: 'Case Plan Questions' });
  const q7 = page.getByRole('textbox', { name: '7. List mandates of court order', exact: true });
  await expect(q7).toHaveValue('SYN: weekly supervised visits ordered.');
  await page.getByRole('button', { name: 'Data source: 7. List mandates of court order' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'User input' })).toBeVisible();
  await page
    .getByRole('textbox', { name: /^3. List the services to facilitate permanency/ })
    .fill('SYN: family therapy from 2026-09-15.');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(() => calls.find((c) => c.method === 'PUT')?.body)
    .toEqual({
      answers: { q3: 'SYN: family therapy from 2026-09-15.', q7: 'SYN: weekly supervised visits ordered.' },
    });
  await page.getByRole('button', { name: 'Send for supervisor approval' }).click();
  await expect
    .poll(() => calls.some((c) => c.path.endsWith('/case-plans/SYN-cp-1/transitions/submit')))
    .toBe(true);
});

test('the supervisor approves or returns; an approved plan shows its 6-month review', async ({ page }) => {
  const calls = await casePlanApi(page, [
    version({
      id: 'SYN-cp-2',
      versionNo: 2,
      timeFrame: '61-days-6-months',
      timeFrameLabel: '61 days – 6 months',
      status: 'submitted',
      statusLabel: 'Waiting for the supervisor',
      editable: false,
      submittedByName: 'SYN Worker Lane',
      submittedOn: '2026-11-04',
      checks: [],
      approval: { id: 'SYN-ap-cp-2', version: 1 },
    }),
    version({
      status: 'approved',
      statusLabel: 'Approved (current plan)',
      editable: false,
      decidedByName: 'SYN Supervisor Park',
      decidedOn: '2026-10-20',
      reviewDueOn: '2027-04-20',
      reviewStatus: 'due',
      checks: [],
    }),
  ]);
  await openCasePlan(page);
  await expect(page.getByRole('heading', { name: /Case plan version 2 · 61 days – 6 months/ })).toBeVisible();
  await pickSection(page, 'tab', { name: 'Case Plan Questions' });
  await expect(page.getByText('SYN: weekly supervised visits ordered.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send for supervisor approval' })).toHaveCount(0);
  const decision = page.getByRole('group', { name: 'Supervisor decision' });
  await expect(decision.getByRole('button', { name: 'Return' })).toBeDisabled();
  await expectAccessible(page);
  await decision.getByRole('button', { name: 'Approve' }).click();
  await expect
    .poll(() => calls.find((c) => c.path.endsWith('/work/approvals/SYN-ap-cp-2/decide'))?.body)
    .toMatchObject({ decision: 'approve' });
  await page.getByRole('button', { name: 'View version 1' }).click();
  await expect(page.getByText(/Next case plan review due/)).toBeVisible();
  await expectAccessible(page);
});
