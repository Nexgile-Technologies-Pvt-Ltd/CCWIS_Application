import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { PERSONS } from './fixtures-cps-ir';
import { PERMANENCY_PLAN, SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 235 (spec part B, B10; OOH-34 to OOH-36): the permanency plan tab. The B10 grid with
 * the plan review due date and status; Add Permanency Plan with Parent 1 and Parent 2, the
 * read-only Removal Date and the Achieved Date; the ten questions word for word, each with
 * "Explanation required", SAVE (draft) and SUBMIT; TPR status and dates with View more; the review
 * history with the supervisor step; the supervisor's "Permanency plan review" with APPROVE / REJECT
 * on the full plan; and the audit log. Zero WCAG 2.2 AA violations at every configured width.
 * Synthetic data only.
 */
const QUESTIONS: readonly (readonly [string, string | null])[] = [
  [
    "If the permanency plan is to return home or relative placement, is the placement in close proximity to the child's family?",
    'yes-no-na',
  ],
  [
    "Discuss how the caregiver is meeting the safety needs of the child as well as the appropriateness and the restrictiveness of the present placement, the child's adjustment to the placement, and how the placement meets the best interest and the special needs of the child.",
    null,
  ],
  [
    "Discuss and explain changes in the child's placement during the last 6 months; discuss any anticipated changes in placement in the next 6 months.",
    null,
  ],
  ['Describe how the worker is carrying out specific court orders pertaining to the child.', null],
  [
    'Document what steps have been taken to finalize the placement for children whose permanency plan is adoption or placement at another permanent home?',
    null,
  ],
  ['What efforts were made to promote permanency for the child during this assessment period?', null],
  ['Has a Lifebook been prepared? If no, Explain?', 'yes-no'],
  [
    "Describe the parent's compliance in developing and carrying out the terms of the Service Agreement (include dates of case planning meetings, in working with the caseworker to develop the case plan. Discuss specific outcomes of ongoing and past services offered to the parent(s) during this assessment period).",
    null,
  ],
  ['Does the Provider agree with the Permanency Plan?', 'yes-no-na'],
  [
    "Discuss services being provided to other significant persons including contacts with siblings, extended family, permanent foster parents, prospective adoptive parents, etc. Describe the child's relationship with these significant others. Explain why child not placed with siblings.",
    null,
  ],
];
/** The casework.permanency-questions v2 product default, as the forms route serves it. */
const QUESTIONS_FORM = {
  version: 2,
  definition: {
    key: 'casework.permanency-questions',
    version: 2,
    sections: QUESTIONS.map(([label, codeTable], i) => ({
      key: `question${i + 1}`,
      label: `Question ${i + 1}`,
      fields: [
        codeTable
          ? { key: `q${i + 1}`, label, type: 'radio', codeTable, required: true }
          : { key: `q${i + 1}`, label, type: 'textarea', required: true, maxLength: 4000 },
        {
          key: `q${i + 1}Explanation`,
          label: 'Explanation required',
          type: 'textarea',
          required: true,
          maxLength: 4000,
        },
      ],
    })),
  },
};
const CODES: Record<string, { key: string; label: string }[]> = {
  'yes-no': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  'yes-no-na': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
    { key: 'na', label: 'N/A' },
  ],
  'permanency-tpr-status': [
    { key: 'none', label: 'Not terminated' },
    { key: 'partial', label: 'Terminated for one parent' },
    { key: 'all', label: 'Terminated for all parents on the plan' },
  ],
  'permanency-review-status': [
    { key: 'recorded', label: 'Recorded' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'approved', label: 'Approved' },
    { key: 'returned', label: 'Rejected' },
    { key: 'due', label: 'Due' },
    { key: 'overdue', label: 'Overdue' },
    { key: 'not-applicable', label: 'Not applicable' },
  ],
  'tpr-status': [{ key: 'terminated', label: 'Terminated by the court' }],
  'permanency-goal': [
    { key: 'reunification', label: 'Reunification' },
    { key: 'adoption', label: 'Adoption' },
    { key: 'guardianship-relative', label: 'Custody and Guardianship with a Relative' },
    { key: 'appla', label: 'Another planned permanent living arrangement' },
  ],
};

const reviewOf = (id: string, fields: Record<string, unknown>) => ({
  id,
  reviewedOn: '2026-10-20',
  remainsAppropriate: true,
  progress: 'SYN: weekly visits; school stable.',
  barriers: null,
  status: 'approved',
  submittedByName: 'SYN Worker Lane',
  submittedOn: '2026-10-20',
  reviewedByName: 'SYN Supervisor Park',
  decidedOn: '2026-10-21',
  decisionNote: null,
  approval: null,
  ...fields,
});
/** The current plan: Parent 1 with rights terminated, a review approved and one waiting. */
const CURRENT = {
  ...PERMANENCY_PLAN,
  id: 'SYN-pp-235-1',
  version: 4,
  courtGoal: null,
  parent1PersonId: PERSONS.parent.id,
  parent1Name: 'Jordan Testcase',
  parent2PersonId: null,
  parent2Name: null,
  removalDate: '2026-09-01',
  achievedOn: null,
  tpr: {
    status: 'all',
    parent1: { status: 'terminated', effectiveOn: '2026-10-01', appealed: false },
    parent2: null,
  },
  reviewDueOn: '2027-04-19',
  reviewStatus: 'submitted',
  approval: null,
  questions: { q1: 'yes', q1Explanation: 'SYN: near the family home.' },
  reviews: [
    reviewOf('SYN-rv-2', {
      reviewedOn: '2026-11-01',
      status: 'submitted',
      submittedOn: '2026-11-01',
      reviewedByName: null,
      decidedOn: null,
      approval: { id: 'SYN-ap-rv-2', version: 0 },
    }),
    reviewOf('SYN-rv-1', {}),
  ],
};
/** A new version waiting for the supervisor, with every question answered. */
const SUBMITTED = {
  ...CURRENT,
  id: 'SYN-pp-235-2',
  versionNo: 2,
  version: 2,
  status: 'submitted',
  primaryGoal: 'guardianship-relative',
  concurrentGoal: 'adoption',
  reviewDueOn: null,
  reviewStatus: 'not-applicable',
  approval: { id: 'SYN-ap-pp-2', version: 1 },
  questions: Object.fromEntries(
    QUESTIONS.flatMap((_, i) => [
      [`q${i + 1}`, i === 0 || i === 8 ? 'yes' : i === 6 ? 'no' : `SYN: answer ${i + 1}.`],
      [`q${i + 1}Explanation`, `SYN: explanation ${i + 1}.`],
    ]),
  ),
  reviews: [],
};
/** A draft the worker is still completing: Parent 1 missing, one question answered. */
const DRAFT = {
  ...SUBMITTED,
  id: 'SYN-pp-235-3',
  status: 'draft',
  approval: null,
  parent1PersonId: null,
  parent1Name: null,
  questions: { q1: 'yes', q1Explanation: 'SYN: near the family home.' },
  checks: [
    {
      key: 'goals-recorded',
      label: 'A primary and a different concurrent goal',
      met: true,
      detail: 'Recorded',
    },
    { key: 'parent-recorded', label: 'Parent 1 is recorded', met: false, detail: 'Choose Parent 1' },
    {
      key: 'questions-answered',
      label: 'Every plan question has an answer and an explanation',
      met: false,
      detail: '18 answers or explanations still missing',
    },
  ],
};
const AUDIT = [
  {
    at: '2026-11-01T15:00:00.000Z',
    by: 'SYN Worker Lane',
    record: 'Plan review',
    action: 'insert',
    changes: [],
  },
  {
    at: '2026-10-21T15:00:00.000Z',
    by: 'SYN Supervisor Park',
    record: 'Permanency plan',
    action: 'update',
    changes: [{ field: 'Status', from: 'submitted', to: 'approved' }],
  },
];

async function permanencyApi(page: Page, plans: unknown[]) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  await mockApi(page);
  // Registered after mockApi, so these win for their paths.
  for (const [table, values] of Object.entries(CODES))
    await page.route(`**/api/v1/config/code-tables/${table}/values`, (route) =>
      route.fulfill({ json: values }),
    );
  await page.route('**/api/v1/work/forms/casework.permanency-questions', (route) =>
    route.fulfill({ json: QUESTIONS_FORM }),
  );
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}/permanency`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: plans })
      : (calls.push({ method: 'POST', path: 'plan', body: route.request().postDataJSON() }),
        route.fulfill({ status: 201, json: { id: 'SYN-pp-new' } })),
  );
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}/permanency/audit-log`, (route) =>
    route.fulfill({ json: AUDIT }),
  );
  await page.route('**/api/v1/casework/permanency/**', (route) => {
    const url = new URL(route.request().url());
    calls.push({
      method: route.request().method(),
      path: url.pathname,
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

async function openPermanency(page: Page) {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Permanency' }).click();
  await expect(page.getByRole('heading', { name: 'Permanency plans', level: 2 })).toBeVisible();
}

test('the B10 grid, TPR with View more, the review history with the supervisor step and the audit log', async ({
  page,
}) => {
  await permanencyApi(page, [CURRENT]);
  await openPermanency(page);
  const grid = page.getByRole('table', { name: 'Permanency plans' });
  for (const name of [
    'Permanency plan',
    'Concurrent',
    'Plan established date',
    'Plan end date',
    'Status',
    'Action',
    'Plan review due date',
    'Plan review status',
  ])
    await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(grid.getByRole('row')).toHaveCount(2);
  await expect(grid.getByText('Waiting for the supervisor')).toBeVisible();
  await expect(grid.getByRole('button', { name: /^View Avery Testcase version 1/ })).toBeVisible();
  // The newest plan is open below the grid.
  const plan = page.getByRole('article', { name: /Avery Testcase · version 1/ });
  await expect(plan.getByText('Jordan Testcase').first()).toBeVisible();
  await expect(plan.getByText('Terminated for all parents on the plan')).toBeVisible();
  await plan.getByText('View more').click();
  await expect(plan.getByText(/Jordan Testcase: Terminated by the court/)).toBeVisible();
  const history = page.getByRole('table', { name: 'Review history' });
  for (const name of [
    'Submitted by caseworker',
    'Submitted on',
    'Reviewed by supervisor',
    'Reviewed on',
    'Is the primary permanency plan remaining the same?',
    'Review status',
  ])
    await expect(history.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(history.getByText('SYN Supervisor Park')).toBeVisible();
  await expect(history.getByRole('cell', { name: 'Waiting for the supervisor' })).toBeVisible();
  // A review is waiting: the worker cannot submit another one.
  await expect(page.getByRole('group', { name: 'Review the plan' })).toHaveCount(0);
  await page.getByText('Audit log').click();
  await expect(
    page.getByRole('table', { name: /Audit log of the permanency plans/ }).getByText('SYN Supervisor Park'),
  ).toBeVisible();
  await expectAccessible(page);
});

test('Add Permanency Plan: Parent 1 and Parent 2, the read-only Removal Date and the Achieved Date', async ({
  page,
}) => {
  const calls = await permanencyApi(page, [{ ...CURRENT, reviewStatus: 'due', reviews: [] }]);
  await openPermanency(page);
  await page.getByRole('button', { name: 'Add permanency plan' }).click();
  const form = page.getByRole('group', { name: 'Add Permanency Plan' });
  await form.getByLabel(/^Child/).selectOption({ label: 'Avery Testcase' });
  await form.getByLabel(/^Primary Permanency Plan/).selectOption('reunification');
  await form.getByLabel(/^Concurrent Permanency Plan/).selectOption('adoption');
  // Parent 1 and Parent 2 list the case's persons other than the child.
  const parent1 = form.getByLabel(/^Parent 1 Name/);
  await expect(parent1.getByRole('option', { name: 'Avery Testcase' })).toHaveCount(0);
  await parent1.selectOption({ label: 'Jordan Testcase' });
  await expect(form.getByLabel('Removal Date')).not.toBeEditable();
  await expect(form.getByLabel('Achieved Date')).toBeVisible();
  await expect(form.getByText(/youth 14 and over/)).toBeVisible();
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(() => calls.find((c) => c.path === 'plan')?.body)
    .toMatchObject({
      childPersonId: PERSONS.child.id,
      primaryGoal: 'reunification',
      concurrentGoal: 'adoption',
      parent1PersonId: PERSONS.parent.id,
    });
});

test('the ten questions word for word with "Explanation required"; SAVE keeps a draft', async ({ page }) => {
  const calls = await permanencyApi(page, [DRAFT, CURRENT]);
  await openPermanency(page);
  const plan = page.getByRole('article', { name: /Avery Testcase · version 2/ });
  await expect(plan.getByText('18 answers or explanations still missing')).toBeVisible();
  for (const [text] of QUESTIONS) await expect(plan.getByText(text).first()).toBeVisible();
  await expect(plan.getByLabel('Explanation required')).toHaveCount(10);
  await expect(plan.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  await expect(plan.getByRole('button', { name: 'Submit', exact: true })).toBeVisible();
  await expectAccessible(page);
  await plan.getByRole('group', { name: 'Question 7' }).getByLabel('No').check();
  await plan.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(() => calls.find((c) => c.method === 'PUT' && c.path.endsWith('/questions'))?.body)
    .toMatchObject({ answers: { q1: 'yes', q7: 'no' } });
  expect(calls.some((c) => c.path.endsWith('/transitions/submit'))).toBe(false);
});

test('"Permanency plan review": the supervisor reviews the full plan, then approves or rejects', async ({
  page,
}) => {
  const calls = await permanencyApi(page, [SUBMITTED, CURRENT]);
  await openPermanency(page);
  const review = page.getByRole('region', { name: 'Permanency plan review' });
  await expect(review.getByRole('article')).toHaveCount(2);
  await review.getByRole('button', { name: /^Review Avery Testcase version 2/ }).click();
  const item = review.getByRole('article').first();
  await expect(item.getByText('Custody and Guardianship with a Relative')).toBeVisible();
  await expect(item.getByRole('button', { name: 'Reject' })).toBeDisabled();
  await expectAccessible(page);
  await item.getByLabel(/^Comments/).fill('SYN: add the school contact.');
  await item.getByRole('button', { name: 'Reject' }).click();
  await expect
    .poll(() => calls.find((c) => c.path.endsWith('/approvals/SYN-ap-pp-2/decide'))?.body)
    .toEqual({ decision: 'return', note: 'SYN: add the school contact.' });
  await review.getByRole('button', { name: /^Review Avery Testcase version 1/ }).click();
  await review.getByRole('article').nth(1).getByRole('button', { name: 'Approve' }).click();
  await expect
    .poll(() => calls.find((c) => c.path.endsWith('/approvals/SYN-ap-rv-2/decide'))?.body)
    .toMatchObject({ decision: 'approve' });
});

/** Demo validation of video 15 (B10): the Removal Date shows for a child's FIRST plan, from the case's removal. */
test('Add Permanency Plan for a child with no plan yet: the Removal Date comes from the removal', async ({
  page,
}) => {
  await permanencyApi(page, []);
  await openPermanency(page);
  await page.getByRole('button', { name: 'Add permanency plan' }).click();
  const form = page.getByRole('group', { name: 'Add Permanency Plan' });
  await form.getByLabel(/^Child/).selectOption({ label: 'Avery Testcase' });
  const removal = form.getByLabel('Removal Date');
  await expect(removal).not.toBeEditable();
  await expect(removal).toHaveValue(/\d/);
});
