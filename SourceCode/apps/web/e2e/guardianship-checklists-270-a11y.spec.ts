import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { GUARDIANSHIP_PLANNING, GUARDIANSHIP_STEPS } from './fixtures-adoption';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 270 (GAP2-8, GAP2-9, GAP2-19, GAP3-9; Q6): the guardianship disclosure checklist
 * (guardians with their relationships, items 1-5 set from the records and read-only, the orientation
 * date after Yes, the note) and the closing checklist (five items, the home study tick with its
 * upload reminder, Print / Clear / Save, the confirmation that saving grants the guardianship).
 * Zero WCAG 2.2 AA violations at every configured width. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const GID = GUARDIANSHIP_PLANNING.id;
const at = (step: string) => `/app/casework/cases/${CASE_ID}/guardianship/${GID}/${step}`;

const yesNo = (key: string, label: string, readOnly = false) => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  required: true,
  width: 'full',
  ...(readOnly ? { readOnly: true } : {}),
});
/** A synthetic copy of `casework.gap-disclosure` v2 (some of its sixteen items). */
const DISCLOSURE_FORM = {
  version: 2,
  definition: {
    key: 'casework.gap-disclosure',
    version: 2,
    sections: [
      {
        key: 'disclosure',
        label: 'Disclosure',
        fields: [
          { key: 'disclosureOn', label: 'Disclosure date', type: 'date', readOnly: true },
          { key: 'planningMeetingOn', label: 'Date of planning meeting', type: 'date', required: true },
          { key: 'successorGuardian', label: 'Enter name of the successor guardian', type: 'text' },
        ],
      },
      {
        key: 'checklist',
        label: 'Checklist',
        fields: [
          yesNo(
            'committedSixMonths',
            '1. The child has been committed to the agency and placed with the provider for at least six (6) months.',
            true,
          ),
          yesNo(
            'providerApproved',
            '2. The provider is approved for the Guardianship Assistance Program.',
            true,
          ),
          yesNo(
            'orientation',
            '8. The caregiver attended an orientation meeting or received an overview from the caseworker.',
          ),
          {
            key: 'orientationOn',
            label: 'Orientation meeting date',
            type: 'date',
            required: true,
            indent: true,
            visibleWhen: { field: 'orientation', equals: 'yes' },
          },
          yesNo(
            'suspensionRule',
            '16. The caregiver understands that the assistance will immediately be suspended if the child is no longer living with the guardian. The assistance will be terminated if the child is not returned to the custody of the guardian within sixty (60) days.',
          ),
        ],
      },
      {
        key: 'child',
        label: 'About the child',
        fields: [
          {
            key: 'attachedPrimary',
            label: 'Does the child demonstrate a strong attachment to the primary guardian?',
            type: 'radio',
            codeTable: 'yes-no-na',
            default: 'na',
          },
        ],
      },
    ],
  },
};

const DERIVED = [
  { key: 'committedSixMonths', value: 'yes', detail: "7 months with the guardian's home (6 needed)" },
  { key: 'providerApproved', value: 'yes', detail: 'Relative Foster Care' },
  { key: 'under18', value: 'yes', detail: 'Age 2 today' },
  {
    key: 'reunificationRuledOut',
    value: 'yes',
    detail: 'Reunification is not a goal of the approved permanency plan',
  },
  { key: 'adoptionRuledOut', value: 'yes', detail: 'Adoption is not a goal of the approved permanency plan' },
];

type Docs = typeof GUARDIANSHIP_PLANNING.documents;

async function withGuardianship(
  page: Page,
  changes: Record<string, unknown>,
  steps = GUARDIANSHIP_STEPS.steps,
) {
  await page.route(`**/api/v1/casework/cases/${CASE_ID}/guardianships`, (route) =>
    route.fulfill({ json: [{ ...GUARDIANSHIP_PLANNING, ...changes, steps }] }),
  );
  await page.route(`**/api/v1/casework/guardianships/${GID}/steps`, (route) =>
    route.fulfill({ json: { ...GUARDIANSHIP_STEPS, caseId: CASE_ID, steps } }),
  );
}

async function codes(page: Page) {
  await page.route('**/api/v1/config/code-tables/yes-no/values', (route) =>
    route.fulfill({
      json: [
        { key: 'yes', label: 'Yes' },
        { key: 'no', label: 'No' },
      ],
    }),
  );
  await page.route('**/api/v1/config/code-tables/yes-no-na/values', (route) =>
    route.fulfill({
      json: [
        { key: 'yes', label: 'Yes' },
        { key: 'no', label: 'No' },
        { key: 'na', label: 'NA' },
      ],
    }),
  );
}

test('disclosure: guardians with relationships, items 1-5 from the records, orientation date after Yes', async ({
  page,
}) => {
  await mockApi(page);
  await codes(page);
  await page.route('**/api/v1/work/forms/casework.gap-disclosure', (route) =>
    route.fulfill({ json: DISCLOSURE_FORM }),
  );
  const docs: Docs = GUARDIANSHIP_PLANNING.documents;
  await withGuardianship(
    page,
    {
      documents: {
        ...docs,
        disclosure: {
          status: 'none',
          answers: null,
          derived: DERIVED,
          prefill: { disclosureOn: '2026-11-11', planningMeetingOn: '2026-10-01', successorGuardian: null },
        },
      },
      disclosureInfo: {
        providerId: 'SYN-PRV-43',
        providerName: 'SYN Kin Home Willow',
        guardians: [
          {
            position: 'primary',
            name: 'SYN Guardian Rowe',
            birthDate: '1975-04-02',
            relationship: 'Maternal Uncle',
          },
          {
            position: 'secondary',
            name: 'SYN Guardian Vale',
            birthDate: '1977-06-09',
            relationship: 'Maternal Aunt',
          },
        ],
        enteredBy: null,
        history: [],
      },
    },
    GUARDIANSHIP_STEPS.steps.map((s) => (s.key === 'disclosure' ? { ...s, status: 'not-started' } : s)),
  );
  await page.goto(at('disclosure'));
  const details = page.getByRole('region', { name: 'Disclosure checklist details' });
  await expect(details.getByText('Secondary guardian date of birth')).toBeVisible();
  await expect(details.getByText('Maternal Aunt')).toBeVisible();
  const records = page.getByRole('region', { name: 'Items set from the records' });
  await expect(records.getByText("7 months with the guardian's home (6 needed)")).toBeVisible();
  const form = page.getByRole('region', { name: 'Guardianship disclosure checklist' });
  const item1 = form.getByRole('group', { name: /^1\. The child has been committed to the agency/ });
  await expect(item1.getByRole('radio', { name: 'Yes' })).toBeChecked();
  await expect(item1.getByRole('radio', { name: 'No' })).toBeDisabled();
  await expect(form.getByLabel('Disclosure date')).toHaveValue('2026-11-11');
  await expect(form.getByLabel(/Date of planning meeting/)).toHaveValue('2026-10-01');
  await expect(form.getByLabel(/Orientation meeting date/)).toHaveCount(0);
  await form
    .getByRole('group', { name: /^8\. The caregiver attended an orientation meeting/ })
    .getByRole('radio', { name: 'Yes' })
    .check();
  await expect(form.getByLabel(/Orientation meeting date/)).toBeVisible();
  await expect(page.getByText(/every item on the disclosure checklist must be Yes/)).toBeVisible();
  // Nothing waits for the supervisor: no decision box.
  await expect(page.getByRole('form', { name: 'Approval status' })).toHaveCount(0);
  await expectAccessible(page);
});

test('disclosure: the supervisor decides on the step, Approved or Denied with a reason', async ({ page }) => {
  await mockApi(page);
  await codes(page);
  await page.route('**/api/v1/work/forms/casework.gap-disclosure', (route) =>
    route.fulfill({ json: DISCLOSURE_FORM }),
  );
  const docs: Docs = GUARDIANSHIP_PLANNING.documents;
  await withGuardianship(
    page,
    {
      documents: {
        ...docs,
        disclosure: {
          status: 'submitted',
          answers: { committedSixMonths: 'yes', providerApproved: 'yes', orientation: 'yes' },
          derived: DERIVED,
        },
      },
      disclosureInfo: {
        providerId: 'SYN-PRV-43',
        providerName: 'SYN Kin Home Willow',
        guardians: [],
        enteredBy: 'SYN Case Worker',
        pending: { id: 'ap-gap-dis', version: 3, submittedBy: 'syn-user-0099' },
        history: [
          { at: '2026-11-10T15:00:00Z', by: 'SYN Case Worker', event: 'Sent for approval', note: null },
        ],
      },
    },
    GUARDIANSHIP_STEPS.steps.map((s) => (s.key === 'disclosure' ? { ...s, status: 'submitted' } : s)),
  );
  let decided: unknown = null;
  await page.route('**/api/v1/work/approvals/ap-gap-dis/decide', (r) => {
    decided = { body: r.request().postDataJSON(), ifMatch: r.request().headers()['if-match'] };
    return r.fulfill({ status: 201, json: { id: 'ap-gap-dis', status: 'returned' } });
  });
  await page.goto(at('disclosure'));
  const decision = page.getByRole('form', { name: 'Approval status' });
  await expect(decision.getByRole('radio', { name: 'Approved' })).toBeVisible();
  const submit = decision.getByRole('button', { name: 'Submit' });
  await expect(submit).toBeDisabled();
  await decision.getByRole('radio', { name: 'Denied' }).check();
  // Denied needs a reason.
  await expect(decision.getByText('(required)').last()).toBeVisible();
  await expect(submit).toBeDisabled();
  await decision.getByLabel(/Reason/).fill('SYN: item 8 needs the orientation date.');
  await expect(submit).toBeEnabled();
  await expectAccessible(page);
  await submit.click();
  await expect
    .poll(() => decided)
    .toEqual({ body: { decision: 'return', note: 'SYN: item 8 needs the orientation date.' }, ifMatch: '3' });
});

/** The closing checklist with every finalisation check met (only the items decide). */
const READY = {
  checks: GUARDIANSHIP_PLANNING.checks.map((c) => ({ ...c, met: true })),
  documents: {
    ...GUARDIANSHIP_PLANNING.documents,
    closing: {
      ...GUARDIANSHIP_PLANNING.documents.closing,
      checks: GUARDIANSHIP_PLANNING.documents.closing.checks.map((c) =>
        c.key === 'removals-ended' ? { ...c, met: true, detail: 'Ended' } : c,
      ),
    },
  },
};

test('closing: the home study tick reminds to upload; Clear; Save confirms that it grants the guardianship', async ({
  page,
}) => {
  await mockApi(page);
  await withGuardianship(page, READY);
  let sent: unknown = null;
  await page.route(`**/api/v1/casework/guardianships/${GID}/closing`, async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ status: 201, json: { ...GUARDIANSHIP_PLANNING, status: 'finalised' } });
  });
  await page.goto(at('closing'));
  const list = page.getByRole('group', { name: 'Closing checklist' });
  await expect(list.getByRole('checkbox')).toHaveCount(5);
  const study = list.getByRole('checkbox', { name: /Caregiver completed a comprehensive home study/ });
  await expect(study).toBeEnabled();
  await expect(list.getByRole('checkbox', { name: /awarded custody and guardianship/ })).toBeChecked();
  await expect(list.getByRole('checkbox', { name: /awarded custody and guardianship/ })).toBeDisabled();
  await expect(list.getByText('From the records: 1 open: ended when the checklist is saved')).toBeVisible();
  const save = page.getByRole('button', { name: 'Save the closing checklist' });
  await expect(save).toBeDisabled();
  await study.check();
  await expect(
    page.getByText("Please make sure the caregiver's comprehensive home study document is uploaded."),
  ).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(study).not.toBeChecked();
  await expect(save).toBeDisabled();
  await study.check();
  await save.click();
  const dialog = page.getByRole('dialog', { name: 'Save the closing checklist?' });
  await expect(dialog.getByText('Saving the closing checklist grants the guardianship.')).toBeVisible();
  await expect(dialog.getByText("It also ends the child's open service logs.")).toBeVisible();
  await dialog.getByRole('button', { name: 'Save and grant the guardianship' }).click();
  await expect.poll(() => sent).toEqual({ homeStudyConfirmed: true });
});

test('closing: unmet finalisation checks are listed and keep Save off; a saved checklist is read-only', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(at('closing'));
  await expect(page.getByText('Saving also needs', { exact: true })).toBeVisible();
  await expect(page.getByText(/Placed with the guardian for at least 6 months: Not placed/)).toBeVisible();
  await page.getByRole('checkbox', { name: /Caregiver completed a comprehensive home study/ }).check();
  await expect(page.getByRole('button', { name: 'Save the closing checklist' })).toBeDisabled();
  await expectAccessible(page);

  await withGuardianship(
    page,
    {
      ...READY,
      status: 'finalised',
      documents: {
        ...READY.documents,
        closing: {
          ...READY.documents.closing,
          completedOn: '2026-11-11',
          homeStudyConfirmed: true,
          checks: READY.documents.closing.checks.map((c) => ({ ...c, met: true })),
        },
      },
    },
    GUARDIANSHIP_STEPS.steps.map((s) =>
      s.key === 'closing'
        ? { ...s, status: 'saved' }
        : s.key === 'subsidy-rate'
          ? { ...s, locked: false, lockedReason: null }
          : s,
    ),
  );
  await page.reload();
  await expect(page.getByText('Closing checklist saved', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save the closing checklist' })).toHaveCount(0);
  await expect(
    page.getByRole('checkbox', { name: /Caregiver completed a comprehensive home study/ }),
  ).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();
  await expectAccessible(page);
});
