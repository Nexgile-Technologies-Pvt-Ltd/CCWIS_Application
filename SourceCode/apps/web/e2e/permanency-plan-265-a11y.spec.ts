import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSONS } from './fixtures-cps-ir';
import { PERMANENCY_PLAN, SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 265 (GAP1-5, GAP1-6, GAP1-17, GAP1-31, GAP1-45, GAP4-5, GAP4-32; ADP1-3, ADP1-5…1-7,
 * ADP1-12, ADP2-31, ADP3-21, ADP4-20): the plan row's Proceed into guardianship or adoption
 * planning; the plan review due date with "(N days overdue)"; no plan before a placement; the
 * inline confirmation after submit; "Court order received and uploaded"; the concurrent date
 * following the primary; and the Permanency rail. Zero WCAG 2.2 AA violations. Synthetic data only.
 */
const CODES: Record<string, { key: string; label: string }[]> = {
  'permanency-goal': [
    { key: 'reunification', label: 'Reunification' },
    { key: 'adoption', label: 'Adoption' },
    { key: 'adoption-relative', label: 'Adoption by a relative' },
    { key: 'adoption-non-relative', label: 'Adoption by a non-relative' },
    { key: 'guardianship-relative', label: 'Guardianship by a relative' },
    { key: 'guardianship-non-relative', label: 'Guardianship by a non-relative' },
  ],
  'permanency-review-status': [
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'due', label: 'Due' },
    { key: 'overdue', label: 'Overdue' },
    { key: 'not-applicable', label: 'Not applicable' },
  ],
  'permanency-tpr-status': [{ key: 'none', label: 'Not terminated' }],
  'tpr-status': [{ key: 'terminated', label: 'Terminated by the court' }],
  'yes-no-na': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
    { key: 'na', label: 'N/A' },
  ],
};

/** casework.permanency-questions v3, cut to the court order box and one question for the mock. */
const QUESTIONS_V3 = {
  version: 3,
  definition: {
    key: 'casework.permanency-questions',
    version: 3,
    sections: [
      {
        key: 'courtOrder',
        label: 'Court order',
        fields: [{ key: 'courtOrderReceived', label: 'Court order received and uploaded', type: 'checkbox' }],
      },
      {
        key: 'question1',
        label: 'Question 1',
        fields: [
          {
            key: 'q1',
            label:
              "If the permanency plan is to return home or relative placement, is the placement in close proximity to the child's family?",
            type: 'radio',
            codeTable: 'yes-no-na',
            required: true,
          },
          { key: 'q1Explanation', label: 'Explanation required', type: 'textarea', required: true },
        ],
      },
    ],
  },
};

/** The current guardianship plan: its review was due 07/14/2025 (removal 01/15/2025 + 180 days). */
const GUARDIANSHIP = {
  ...PERMANENCY_PLAN,
  id: 'SYN-pp-265-1',
  version: 3,
  primaryGoal: 'guardianship-relative',
  concurrentGoal: 'guardianship-non-relative',
  goalSetOn: '2025-01-20',
  concurrentSetOn: '2025-01-20',
  courtGoal: null,
  parent1PersonId: PERSONS.parent.id,
  parent1Name: 'Jordan Testcase',
  parent2PersonId: null,
  parent2Name: null,
  removalDate: '2025-01-15',
  tpr: { status: 'none', parent1: null, parent2: null },
  reviewDueOn: '2025-07-14',
  reviewStatus: 'overdue',
  reviewOverdueDays: 144,
  decidedByName: 'SYN Supervisor Park',
  proceed: 'guardianship',
  approval: null,
  questions: { courtOrderReceived: true, q1: 'yes', q1Explanation: 'SYN: near the family home.' },
};
const ADOPTION = {
  ...GUARDIANSHIP,
  id: 'SYN-pp-265-2',
  primaryGoal: 'adoption-non-relative',
  concurrentGoal: 'adoption-relative',
  removalDate: '2025-05-01',
  reviewDueOn: '2025-10-28',
  reviewOverdueDays: 41,
  proceed: 'adoption',
};
/** A draft with the court order box and question 1 answered, ready to submit. */
const DRAFT = {
  ...GUARDIANSHIP,
  id: 'SYN-pp-265-3',
  versionNo: 2,
  status: 'draft',
  reviewDueOn: null,
  reviewStatus: 'not-applicable',
  reviewOverdueDays: 0,
  decidedByName: null,
  proceed: null,
  checks: [],
};

async function permanencyApi(page: Page, plans: unknown[], caseView?: unknown) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  await mockApi(page);
  for (const [table, values] of Object.entries(CODES))
    await page.route(`**/api/v1/config/code-tables/${table}/values`, (route) =>
      route.fulfill({ json: values }),
    );
  await page.route('**/api/v1/work/forms/casework.permanency-questions', (route) =>
    route.fulfill({ json: QUESTIONS_V3 }),
  );
  if (caseView)
    await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}`, (route) =>
      route.fulfill({ json: caseView }),
    );
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}/permanency`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: plans })
      : (calls.push({ method: 'POST', path: 'plan', body: route.request().postDataJSON() }),
        route.fulfill({ status: 201, json: { id: 'SYN-pp-new' } })),
  );
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}/permanency/audit-log`, (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route('**/api/v1/casework/permanency/**', (route) => {
    calls.push({
      method: route.request().method(),
      path: new URL(route.request().url()).pathname,
      body: route.request().postDataJSON(),
    });
    return route.fulfill({ status: route.request().method() === 'PUT' ? 200 : 201, json: {} });
  });
  return calls;
}

async function openPermanency(page: Page) {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Permanency' }).click();
  await expect(page.getByRole('heading', { name: 'Permanency plans', level: 2 })).toBeVisible();
}

test('the review due date with the overdue days, the rail, and Proceed into guardianship planning', async ({
  page,
}) => {
  await permanencyApi(page, [GUARDIANSHIP]);
  await openPermanency(page);
  const grid = page.getByRole('table', { name: 'Permanency plans' });
  await expect(
    grid.getByRole('cell', { name: 'Guardianship by a relative', exact: false }).first(),
  ).toBeVisible();
  await expect(grid.getByText('144 days overdue')).toBeVisible();
  // The rail: the plan, the approver, the review due date and the time in care (tablets fold it).
  const toggle = page.getByRole('button', { name: 'Show case at a glance' });
  if (await toggle.isVisible()) await toggle.click();
  const rail = page.getByRole('region', { name: 'Permanency: Avery Testcase' });
  await expect(rail.getByText('decided by SYN Supervisor Park')).toBeVisible();
  await expect(rail.getByText('Plan review due')).toBeVisible();
  await expect(rail.getByText('144 days overdue')).toBeVisible();
  await expect(rail.getByText(/days, since/)).toBeVisible();
  await expect(rail.getByText('Parental rights: Jordan Testcase')).toBeVisible();
  // The approved plan's questions show the court order box, ticked and read-only.
  await expect(page.getByLabel('Court order received and uploaded')).toBeChecked();
  await expectAccessible(page);
  await grid.getByRole('button', { name: /^Proceed to guardianship planning for Avery Testcase/ }).click();
  // Increment 268: the planning page on the child's Application step.
  await expect(
    page.getByRole('heading', { name: 'Guardianship planning · Avery Testcase', level: 1 }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/guardianship\/[^/]+\/application$/);
  // The permanency rail shows only with the Permanency section.
  await expect(page.getByRole('region', { name: 'Permanency: Avery Testcase' })).toHaveCount(0);
});

test('an approved adoption plan proceeds into adoption planning', async ({ page }) => {
  await permanencyApi(page, [ADOPTION]);
  await openPermanency(page);
  const grid = page.getByRole('table', { name: 'Permanency plans' });
  await expect(grid.getByText('41 days overdue')).toBeVisible();
  await expect(grid.getByRole('button', { name: /Proceed to guardianship planning/ })).toHaveCount(0);
  await grid.getByRole('button', { name: /^Proceed to adoption planning for Avery Testcase/ }).click();
  // Increment 280: the adoption planning page at the TPR recommendation.
  await expect(
    page.getByRole('heading', { name: 'Adoption planning · Avery Testcase', level: 1 }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/adoption\/[^/]+\/tpr-recommendation$/);
});

test('no Proceed and no due date on a plan that is not the current plan', async ({ page }) => {
  await permanencyApi(page, [DRAFT]);
  await openPermanency(page);
  const grid = page.getByRole('table', { name: 'Permanency plans' });
  await expect(grid.getByRole('button', { name: /Proceed to/ })).toHaveCount(0);
  await expect(grid.getByText(/overdue/)).toHaveCount(0);
});

test('"Add a placement before a permanency plan" while the child has no approved placement', async ({
  page,
}) => {
  const unplaced = {
    ...SERVICE_CASE_IN_CARE,
    removals: SERVICE_CASE_IN_CARE.removals.map((r) => ({
      ...r,
      placements: r.placements.map((p) => ({
        ...p,
        status: p.status === 'approved' ? 'submitted' : p.status,
      })),
    })),
  };
  await permanencyApi(page, [], unplaced);
  await openPermanency(page);
  await expect(page.getByText('Add a placement before a permanency plan: Avery Testcase.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add permanency plan' })).toHaveCount(0);
  await expectAccessible(page);
});

test('Add Permanency Plan: the concurrent plan date follows the primary until it is changed', async ({
  page,
}) => {
  await permanencyApi(page, [GUARDIANSHIP]);
  await openPermanency(page);
  await page.getByRole('button', { name: 'Add permanency plan' }).click();
  const form = page.getByRole('group', { name: 'Add Permanency Plan' });
  await form.getByLabel('Plan Established Date (required)').fill('2025-01-20');
  await expect(form.getByLabel('Plan Established Date (concurrent plan)')).toHaveValue('2025-01-20');
  // An edited concurrent date stays.
  await form.getByLabel('Plan Established Date (concurrent plan)').fill('2025-01-22');
  await form.getByLabel('Plan Established Date (required)').fill('2025-01-21');
  await expect(form.getByLabel('Plan Established Date (concurrent plan)')).toHaveValue('2025-01-22');
  await expectAccessible(page);
});

test('SUBMIT confirms inline that the supervisor has the plan; the court order box is sent', async ({
  page,
}) => {
  const calls = await permanencyApi(page, [DRAFT, { ...GUARDIANSHIP, status: 'superseded', proceed: null }]);
  await openPermanency(page);
  // The draft: "Court order received and uploaded" with the questions, then SUBMIT.
  const plan = page.getByRole('article', { name: /Avery Testcase · version 2/ });
  await expect(plan.getByLabel('Court order received and uploaded')).toBeChecked();
  await plan.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'The plan for Avery Testcase is with your supervisor for review.' }),
  ).toBeVisible();
  expect(calls.some((c) => c.path.endsWith('/transitions/submit'))).toBe(true);
  expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
    answers: { courtOrderReceived: true, q1: 'yes' },
  });
  await expectAccessible(page);
});
