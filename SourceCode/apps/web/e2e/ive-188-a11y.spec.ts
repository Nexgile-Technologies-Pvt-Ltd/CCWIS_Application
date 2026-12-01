import { expect, test } from '@playwright/test';
import { IVE_ROW, IVE_VIEW } from './fixtures-ive';
import { PERSON_PROFILE } from './fixtures-person';
import { SESSION } from './fixtures-session';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 188 (IVE-FC-3, FC-4, FC-5, FC-65 dashboard; FC-10 Attachment, Reports, Disposition;
 * FC-33 reimbursable from the finding month; FC-8 Foster Care History): zero WCAG 2.1 AA violations
 * at desktop and 390 px. Synthetic data only.
 */
const removedOn = IVE_VIEW.inherited.legal.removedOn;
const ROW = {
  ...IVE_ROW,
  outcome: null,
  child: {
    ...IVE_ROW.child,
    personNumber: 'P-SYN-1',
    givenName: 'Avery',
    familyName: 'Testcase',
    county: null,
  },
  agency: 'Demo County',
  jurisdiction: 'SYN County A',
  removedOn,
  removalAge: { years: 7, months: 3 },
  reviewPeriod: { start: removedOn, end: null },
  assignmentStatus: 'Assigned',
};
const SUPERVISOR = {
  ...SESSION,
  permissions: { ...SESSION.permissions, 'eligibility.ive.assign': 'use', 'eligibility.ive.approve': 'use' },
};
const APPROVAL = {
  id: '0199c000-0000-7000-8000-0000000000a9',
  recordId: IVE_ROW.id,
  link: 'determinations',
  child: { name: 'Avery Testcase', personNumber: 'P-SYN-1' },
  requestedFrom: 'SYN IV-E Specialist',
  requestedOn: new Date().toISOString(),
  requestedTo: 'IV-E supervisors',
  approvalStatus: 'review',
  program: 'foster-care',
  periodNo: 0,
  periodStart: null,
  periodEnd: null,
};
const month = (n: number) => {
  const d = new Date(`${removedOn}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n, 1);
  return d.toISOString().slice(0, 7);
};

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/eligibility/determinations?**', (r) => r.fulfill({ json: [ROW] }));
  await page.route('**/api/v1/eligibility/approvals?**', (r) => r.fulfill({ json: [APPROVAL] }));
  await page.route(`**/api/v1/eligibility/determinations/${IVE_ROW.id}/disposition`, (r) =>
    r.fulfill({
      json: [
        {
          id: APPROVAL.id,
          title: 'IV-E determination · SVC-26-00003',
          submittedBy: 'SYN IV-E Specialist',
          submittedAt: new Date().toISOString(),
          assignedTo: null,
          status: 'returned',
          decidedBy: 'SYN IV-E Supervisor',
          decidedAt: new Date().toISOString(),
          note: 'SYN: add the court order.',
        },
      ],
    }),
  );
  await page.route('**/api/v1/documents?**', (r) => r.fulfill({ json: [] }));
});

test('the IV-E dashboard: program tabs with Total Cases, the foster care search and columns', async ({
  page,
}) => {
  await page.route('**/api/v1/platform/session', (r) => r.fulfill({ json: SUPERVISOR }));
  await page.goto('/app/eligibility');
  for (const tab of ['Foster Care', 'Guardianship', 'Adoption', 'Adoption Applicability', 'Approvals'])
    await expect(page.getByRole('tab', { name: tab, exact: true })).toBeVisible();
  await expect(page.getByText('Total Cases: 1')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Removal date', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Eligible status', exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Removal age' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '7 yrs 3 mos' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Pending' })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('tab', { name: 'Approvals' }).click();
  await expect(page.getByRole('radio', { name: 'Review' })).toBeChecked();
  await expect(page.getByRole('columnheader', { name: 'Requested from' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Foster Care' })).toBeVisible();
  await expectAccessible(page);
});

test('the determination: reimbursable from the finding month, attachment, reports and disposition', async ({
  page,
}) => {
  await page.route(`**/api/v1/eligibility/determinations/${IVE_ROW.id}`, (r) =>
    r.fulfill({
      json: {
        ...IVE_VIEW,
        claimMonths: [
          {
            month: month(0),
            claimable: false,
            outcome: 'eligible-non-reimbursable',
            reason: 'SYN: later finding',
          },
          { month: month(1), claimable: true, outcome: 'eligible-reimbursable', reason: 'SYN: all met' },
        ],
      },
    }),
  );
  await page.goto(`/app/eligibility/determinations/${IVE_ROW.id}`);
  await expect(page.getByRole('navigation', { name: 'Determination sections' })).toBeVisible();
  await expect(page.getByText(/1 month is eligible but not reimbursable/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Attachment' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Deemed Income Worksheet (PDF)' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Rejected (returned to the specialist)' })).toBeVisible();
  await page.getByRole('button', { name: 'Disposition', exact: true }).click();
  await expectAccessible(page);
});

test('the person profile: Foster care history lists the removal and its IV-E periods', async ({ page }) => {
  await page.route(`**/api/v1/eligibility/persons/${PERSON_PROFILE.id}/foster-care-history`, (r) =>
    r.fulfill({
      json: [
        {
          removalId: '0199c000-0000-7000-8000-0000000000r1',
          episodeNo: 1,
          caseNumber: 'SVC-26-00003',
          removedOn,
          exitOn: null,
          manner: 'court-ordered',
          determinations: [
            {
              id: IVE_ROW.id,
              periodNo: 0,
              periodStart: removedOn,
              periodEnd: null,
              status: 'approved',
              outcome: 'eligible-reimbursable',
            },
          ],
        },
      ],
    }),
  );
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await page.getByRole('tab', { name: 'Foster care history' }).click();
  await expect(page.getByRole('heading', { name: 'Foster care history' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Initial' })).toHaveAttribute(
    'href',
    `/app/eligibility/determinations/${IVE_ROW.id}`,
  );
  await expectAccessible(page);
});
