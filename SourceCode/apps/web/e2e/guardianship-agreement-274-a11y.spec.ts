import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { GUARDIANSHIP_PLANNING, GUARDIANSHIP_STEPS } from './fixtures-adoption';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 274 (GAP1-33…1-41, GAP1-47, GAP2-6; defects D2, D3, D4): the Agreement step of the
 * guardianship planning. The family worker's form (end date the 18th birthday, agreement type,
 * signature dates, drawn or typed signatures with "Please add a signature." cleared on change, the
 * finalization checklist's conditional questions), the agreement grid, the supervisor's read-only
 * view with every saved value and the Approved / Denied decision, the approval history and the rail.
 * Zero WCAG 2.2 AA violations. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const GID = GUARDIANSHIP_PLANNING.id;
const AT = `/app/casework/cases/${CASE_ID}/guardianship/${GID}/agreement`;
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const v = (key: string, label: string) => ({ key, label });
const CODES: Record<string, unknown> = {
  'subsidy-agreement-type': [
    v('title-iv-e-guardianship', 'Title IV-E Guardianship Assistance Agreement'),
    v('state-guardianship', 'State/Tribal Guardianship Assistance Agreement'),
  ],
  'yes-no': [v('yes', 'Yes'), v('no', 'No')],
  'yes-no-na': [v('yes', 'Yes'), v('no', 'No'), v('na', 'N/A')],
};
const yn = (key: string, label: string, codeTable: string, visibleWhen?: unknown) => ({
  key,
  label,
  type: 'radio',
  codeTable,
  required: true,
  ...(visibleWhen ? { visibleWhen } : {}),
});
const onTanf = { field: 'tanf', equals: 'yes' };
const notified = { all: [onTanf, { field: 'incomeAgencyNotified', equals: 'yes' }] };
const CHECKLIST = {
  version: 1,
  definition: {
    key: 'finance.gap-finalization-checklist',
    version: 1,
    sections: [
      {
        key: 'finalization',
        label: 'Finalization checklist',
        fields: [
          yn('tanf', 'Is the child receiving cash assistance (TANF)?', 'yes-no'),
          {
            key: 'tanfAmountCents',
            label: 'Cash assistance (TANF) amount',
            type: 'currency',
            required: true,
            visibleWhen: onTanf,
          },
          yn('incomeAgencyNotified', 'Has the income-assistance agency been notified?', 'yes-no', onTanf),
          {
            key: 'incomeAgencyNotifiedOn',
            label: 'Date the income-assistance agency was notified',
            type: 'date',
            required: true,
            visibleWhen: notified,
          },
          yn(
            'caregiverToldChildSupport',
            'Relative caregiver notified to contact child support',
            'yes-no-na',
            notified,
          ),
          yn(
            'childSupportNotified',
            'Child support has been notified of the custody and guardianship',
            'yes-no-na',
            onTanf,
          ),
        ],
      },
    ],
  },
};
const checks = (met: boolean) => [
  {
    key: 'required-fields',
    label: 'Agreement type, end date and finalization checklist',
    met,
    detail: met ? 'Done' : 'Missing',
  },
  {
    key: 'signer-dates',
    label: 'Signature dates of guardian one and the director or designee',
    met,
    detail: 'Done',
  },
  {
    key: 'signatures',
    label: 'Signatures of guardian one and the director or designee',
    met,
    detail: 'Done',
  },
];
const IN_REVIEW = {
  id: '0199c000-0000-7000-8000-0000000274a1',
  version: 3,
  childPersonId: GUARDIANSHIP_PLANNING.childPersonId,
  program: 'guardianship',
  status: 'review',
  agreementType: 'title-iv-e-guardianship',
  startOn: null,
  endOn: '2042-03-03',
  signer1SignedOn: '2026-10-01',
  signer2SignedOn: null,
  directorSignedOn: '2026-10-02',
  signatures: {
    signer1: { method: 'drawn', dataUrl: PNG, capturedAt: '2026-10-01T15:00:00Z', capturedBy: 'u1' },
    director: {
      method: 'typed',
      typedName: 'SYN Director Designee',
      capturedAt: '2026-10-02T15:00:00Z',
      capturedBy: 'u1',
    },
  },
  signedDocumentUploaded: true,
  checklistAnswers: {
    tanf: 'yes',
    tanfAmountCents: 25000,
    incomeAgencyNotified: 'yes',
    incomeAgencyNotifiedOn: '2026-09-30',
    caregiverToldChildSupport: 'yes',
    childSupportNotified: 'na',
  },
  iveDeterminationId: null,
  payees: [
    {
      position: 1,
      id: '0199c000-0000-7000-8000-0000000274b1',
      providerId: 'SYN-PRV-274',
      name: 'SYN Kin Home Aspen',
    },
  ],
  submittedAt: '2026-10-02T16:00:00Z',
  submittedByName: 'SYN Caseworker',
  decidedAt: null,
  decidedByName: null,
  decisionNote: null,
  updatedAt: '2026-10-02T16:00:00Z',
  updatedByName: 'SYN Caseworker',
  checks: checks(true),
  approval: { id: 'ap-274', version: 1 },
};

async function mockStep(page: Page, agreementStatus: string, list: object) {
  await mockApi(page);
  await page.route(`**/api/v1/casework/guardianships/${GID}/steps`, (route) =>
    route.fulfill({
      json: {
        ...GUARDIANSHIP_STEPS,
        caseId: CASE_ID,
        steps: GUARDIANSHIP_STEPS.steps.map((s) =>
          s.key === 'agreement' ? { ...s, status: agreementStatus, available: true } : s,
        ),
        rail: {
          ...GUARDIANSHIP_STEPS.rail,
          agreement:
            agreementStatus === 'review'
              ? {
                  id: IN_REVIEW.id,
                  status: 'review',
                  startOn: null,
                  endOn: '2042-03-03',
                  agreementType: 'title-iv-e-guardianship',
                }
              : null,
        },
      },
    }),
  );
  await page.route(`**/api/v1/finance/cases/${CASE_ID}/subsidy-agreements*`, (route) =>
    route.fulfill({
      json: {
        caseId: CASE_ID,
        program: 'guardianship',
        types: ['title-iv-e-guardianship', 'state-guardianship'],
        ...list,
      },
    }),
  );
  await page.route('**/api/v1/work/forms/finance.gap-finalization-checklist', (route) =>
    route.fulfill({ json: CHECKLIST }),
  );
  for (const [table, values] of Object.entries(CODES))
    await page.route(`**/api/v1/config/code-tables/${table}/values`, (route) =>
      route.fulfill({ json: values }),
    );
  await page.route('**/api/v1/approvals/subjects/finance.subsidy-agreement/**', (route) =>
    route.fulfill({
      json: [
        {
          id: 'ap-274',
          kind: 'finance.subsidy-agreement',
          title: 'Guardianship agreement review · SC-26-00042',
          status: 'pending',
          requestedAt: '2026-10-02T16:00:00Z',
          requestedByName: 'SYN Caseworker',
          assignedToName: null,
          decidedAt: null,
          decidedByName: null,
          justification: 'Guardianship agreement submitted for review',
          note: null,
        },
      ],
    }),
  );
}

test('the worker drafts the agreement: required signatures, cleared on change, and the checklist', async ({
  page,
}) => {
  await mockStep(page, 'not-started', { canEdit: true, agreements: [] });
  await page.goto(AT);
  await expect(page.getByRole('heading', { name: '2. Agreement', level: 2 })).toBeVisible();
  await expect(page.getByLabel('Assistance agreement type (required)')).toBeVisible();
  await expect(page.getByText("The child's 18th birthday.")).toBeVisible();
  // GAP1-34: with no cash assistance, only the first question is asked.
  const tanf = page.getByRole('group', { name: /Is the child receiving cash assistance \(TANF\)\?/ });
  await expect(tanf).toBeVisible();
  await expect(page.getByText('Has the income-assistance agency been notified?')).toHaveCount(0);
  await tanf.getByLabel('Yes').check();
  await expect(page.getByLabel(/Cash assistance \(TANF\) amount/)).toBeVisible();
  await expect(
    page.getByText('Child support has been notified of the custody and guardianship'),
  ).toBeVisible();
  await page
    .getByRole('group', { name: /Has the income-assistance agency been notified\?/ })
    .getByLabel('Yes')
    .check();
  await expect(page.getByLabel(/Date the income-assistance agency was notified/)).toBeVisible();
  await expect(page.getByText('Relative caregiver notified to contact child support')).toBeVisible();
  // GAP1-35: the two required signatures say so; D2: the message goes when the signature changes.
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Please add a signature.')).toHaveCount(2);
  const director = page.getByRole('group', { name: /Agency director or designee signature/ });
  await director.getByLabel('Type the name').check();
  await director.getByLabel('Full name, typed as the signature').fill('SYN Director Designee');
  await expect(page.getByText('Please add a signature.')).toHaveCount(1);
  await expectAccessible(page);
});

test('the supervisor sees every saved value and decides Approved or Denied (D4)', async ({ page }) => {
  await mockStep(page, 'review', { canEdit: false, agreements: [IN_REVIEW] });
  await page.goto(AT);
  const grid = page.getByRole('table', { name: 'Guardianship agreements' });
  await expect(grid.getByRole('cell', { name: 'From the court order' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'Waiting for the supervisor' })).toBeVisible();
  await expect(grid.getByRole('button', { name: /Edit/ })).toHaveCount(0);
  // Every saved value: the type, the drawn and typed signatures, the date and both child-support answers.
  await expect(page.getByText('Title IV-E Guardianship Assistance Agreement')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Drawn guardian one signature' })).toBeVisible();
  await expect(page.getByText('SYN Director Designee')).toBeVisible();
  await expect(page.getByText('$250.00')).toBeVisible();
  // Who will be paid: the primary guardian's provider (the payees fix).
  await expect(page.getByText('Primary: SYN Kin Home Aspen (SYN-PRV-274)')).toBeVisible();
  await expect(page.getByText('Date the income-assistance agency was notified')).toBeVisible();
  await expect(page.getByText('Relative caregiver notified to contact child support')).toBeVisible();
  await expect(
    page.getByText('Child support has been notified of the custody and guardianship'),
  ).toBeVisible();
  await expect(
    page.getByRole('table', { name: 'Approval history of the guardianship agreement' }),
  ).toBeVisible();
  // Denied needs a reason.
  await page.getByLabel('Denied').check();
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Give the reason for the denial.')).toBeVisible();
  await expectAccessible(page);
});

test('the rail shows the agreement status and dates', async ({ page }) => {
  await mockStep(page, 'review', { canEdit: false, agreements: [IN_REVIEW] });
  await page.goto(AT);
  await expect(page.getByRole('heading', { name: '2. Agreement', level: 2 })).toBeVisible();
  const toggle = page.getByRole('button', { name: 'Show guardianship at a glance' });
  if (await toggle.isVisible()) await toggle.click();
  const card = page.getByRole('complementary').getByRole('region', { name: 'Guardianship agreement' });
  await expect(card).toBeVisible();
  await expect(card.getByText('Waiting for the supervisor')).toBeVisible();
  await expect(card.getByText('When the custody and guardianship order is recorded')).toBeVisible();
  await expectAccessible(page);
});
