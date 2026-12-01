import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { GUARDIANSHIP_PLANNING, GUARDIANSHIP_STEPS } from './fixtures-adoption';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 269 (GAP1-18…1-24, 1-28, 1-29, 1-32, 1-44, 1-46; GAP2-5): the guardianship Application
 * step — the guardians filled in from the placement (masked SSN, reveal), Search provider in a
 * dialog, the form with the right to appeal, the signatures (typed or drawn), the documents only after
 * sending, the approval history and the supervisor's Approved / Denied. Zero WCAG 2.2 AA violations.
 * Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const GID = GUARDIANSHIP_PLANNING.id;
const AT = `/app/casework/cases/${CASE_ID}/guardianship/${GID}/application`;
const DRAWN =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const FORM = {
  definition: {
    key: 'casework.gap-application',
    version: 3,
    sections: [
      {
        key: 'acknowledgements',
        label: 'Eligibility acknowledgements',
        fields: [
          {
            key: 'relative',
            label:
              'Relative caregiver(s) understand that they are a relative for the purposes of custody and guardianship as state rules define.',
            type: 'checkbox',
            required: true,
            width: 'full',
          },
          { key: 'planningMeetingOn', label: 'Date of planning meeting', type: 'date', required: true },
        ],
      },
      {
        key: 'application',
        label: 'Right to appeal and acknowledgement',
        fields: [
          {
            key: 'rightToAppeal',
            label: 'Right to appeal',
            type: 'guidance',
            text: 'The relative caregiver(s) have received notice of their right to request a contested case hearing.',
            width: 'full',
          },
          { key: 'approvedResourceParent', label: 'I am an approved resource parent', type: 'checkbox' },
        ],
      },
    ],
  },
  version: 3,
};
const guardian = (position: 'primary' | 'secondary', name: string, last4: string) => ({
  position,
  providerRefId: '0199c000-0000-7000-8000-0000000000p1',
  providerId: 'SYN-PRV-269',
  providerName: 'SYN Kin Home Alder',
  address: '1 Synthetic Way, Syntown',
  county: 'Syn County',
  name,
  birthDate: position === 'primary' ? '1984-08-23' : '1985-08-14',
  ssnLast4: last4,
});
const INFO = {
  identity: {
    source: 'placement',
    placement: { structure: 'relative-foster-care', allowed: true },
    primary: guardian('primary', 'SYN Primary Guardian', '8113'),
    secondary: guardian('secondary', 'SYN Second Guardian', '6312'),
  },
  signatures: {},
  updatedBy: null,
  documentsOpen: false,
  searchRemovalId: SERVICE_CASE_IN_CARE.removals[0]!.id,
  pending: null,
  history: [],
};

async function withApplication(page: Page, status: string, answers: object | null, info: object) {
  await mockApi(page);
  await page.route('**/api/v1/work/forms/casework.gap-application', (r) => r.fulfill({ json: FORM }));
  await page.route(`**/api/v1/casework/cases/${CASE_ID}/guardianships`, (r) =>
    r.fulfill({
      json: [
        {
          ...GUARDIANSHIP_PLANNING,
          documents: { ...GUARDIANSHIP_PLANNING.documents, application: { status, answers } },
          steps: GUARDIANSHIP_STEPS.steps,
          applicationInfo: { ...INFO, ...info },
        },
      ],
    }),
  );
  await page.route('**/api/v1/documents?**', (r) => r.fulfill({ json: [] }));
}

const step = (page: Page) => page.getByRole('region', { name: 'Guardianship application' });

test('the worker sees the guardians from the placement, the form, the signatures and the upload rule', async ({
  page,
}) => {
  await withApplication(page, 'none', null, {});
  await page.route(`**/api/v1/casework/guardianships/${GID}/guardians/primary/ssn`, (r) =>
    r.fulfill({ status: 201, json: { value: 'SYN0008113' } }),
  );
  await page.goto(AT);
  const s = step(page);
  await expect(s.getByText('Approval status: Not sent')).toBeVisible();
  await expect(s.getByText(/Filled in from the child's current placement/)).toBeVisible();
  const primary = s.getByRole('region', { name: 'Primary guardian' });
  await expect(primary.getByText('SYN-PRV-269 · SYN Kin Home Alder')).toBeVisible();
  await expect(primary.getByText('1 Synthetic Way, Syntown (County: Syn County)')).toBeVisible();
  await expect(primary.getByText('•••••8113')).toBeVisible();
  await expect(
    s.getByRole('region', { name: 'Secondary guardian' }).getByText('SYN Second Guardian'),
  ).toBeVisible();
  // D5: the secondary guardian's date of birth has its proper label.
  await expect(s.getByText('Secondary guardian date of birth', { exact: true })).toBeVisible();
  await expect(s.getByText('Right to appeal', { exact: true })).toBeVisible();
  await expect(s.getByText('Send the application for approval before uploading a file.')).toBeVisible();
  const signatures = s.getByRole('group', { name: 'Signatures' });
  await expect(signatures.locator('p.label', { hasText: 'Primary guardian signature' })).toBeVisible();
  await expect(signatures.locator('p.label', { hasText: 'Guardian two signature' })).toBeVisible();
  await expect(signatures.locator('p.label', { hasText: 'Director or designee signature' })).toBeVisible();
  await expect(signatures.getByLabel("Signer's name").first()).toHaveValue('SYN Primary Guardian');
  // Not saved yet: nothing to send.
  await expect(s.getByRole('button', { name: 'Submit for approval' })).toHaveCount(0);
  await expectAccessible(page);
  await primary.getByRole('button', { name: /^Show/ }).click();
  await expect(primary.getByText('SYN0008113')).toBeVisible();
});

test('Search provider opens the provider search in a dialog', async ({ page }) => {
  await withApplication(page, 'none', null, {
    identity: {
      source: null,
      placement: { structure: 'group-home', allowed: false },
      primary: null,
      secondary: null,
    },
  });
  await page.goto(AT);
  const s = step(page);
  await expect(s.getByText(/does not allow guardianship assistance/)).toBeVisible();
  await s.getByRole('button', { name: 'Search provider' }).click();
  const dialog = page.getByRole('dialog', { name: 'Provider search' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Search provider' })).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('the supervisor sees every saved value and decides Approved or Denied with a reason', async ({
  page,
}) => {
  await withApplication(
    page,
    'submitted',
    { relative: true, planningMeetingOn: '2026-09-01', approvedResourceParent: true },
    {
      signatures: {
        primary: {
          method: 'drawn',
          typedName: 'SYN Primary Guardian',
          dataUrl: DRAWN,
          capturedAt: '2026-09-02T15:00:00Z',
          capturedBy: 'syn-user-0099',
        },
        director: {
          method: 'typed',
          typedName: 'SYN Director',
          dataUrl: null,
          capturedAt: '2026-09-02T15:05:00Z',
          capturedBy: 'syn-user-0099',
        },
      },
      updatedBy: 'SYN Case Worker',
      documentsOpen: true,
      pending: { id: 'ap-gap-269', version: 1, submittedBy: 'syn-user-0099' },
      history: [
        {
          id: 'ap-gap-269',
          requestedAt: '2026-09-02T15:10:00Z',
          requestedBy: 'SYN Case Worker',
          status: 'pending',
          decidedAt: null,
          decidedBy: null,
          note: null,
        },
      ],
    },
  );
  let decided: unknown = null;
  await page.route('**/api/v1/work/approvals/ap-gap-269/decide', (r) => {
    decided = r.request().postDataJSON();
    return r.fulfill({ status: 201, json: { id: 'ap-gap-269', status: 'returned' } });
  });
  await page.goto(AT);
  const s = step(page);
  await expect(s.getByText('Approval status: Review')).toBeVisible();
  await expect(s.getByText('Updated by SYN Case Worker')).toBeVisible();
  // D4: the saved drawing and the typed signature are shown read-only.
  await expect(
    s.getByRole('img', { name: 'Primary guardian signature of SYN Primary Guardian' }),
  ).toBeVisible();
  await expect(s.getByText(/Typed by SYN Director/)).toBeVisible();
  await expect(s.getByRole('button', { name: /Save the signature/ })).toHaveCount(0);
  await expect(s.getByRole('heading', { name: 'Documents' })).toBeVisible();
  const history = s.getByRole('table');
  await expect(history.getByRole('columnheader', { name: 'Approved or denied by' })).toBeVisible();
  await expect(history.getByRole('cell', { name: 'Review' })).toBeVisible();
  const decision = s.getByRole('group', { name: 'Approval status' });
  await decision.getByLabel('Denied').check();
  await expect(decision.getByRole('button', { name: 'Submit' })).toBeDisabled();
  await decision.getByLabel(/Comments/).fill('SYN: the signed copy is missing a page.');
  await expectAccessible(page);
  await decision.getByRole('button', { name: 'Submit' }).click();
  await expect
    .poll(() => decided)
    .toEqual({ decision: 'return', note: 'SYN: the signed copy is missing a page.' });
});

test('the rail lists the approval history with the reason of a denial', async ({ page }) => {
  await withApplication(page, 'approved', { relative: true, planningMeetingOn: '2026-09-01' }, {});
  await page.route(`**/api/v1/casework/guardianships/${GID}/steps`, (r) =>
    r.fulfill({
      json: {
        ...GUARDIANSHIP_STEPS,
        caseId: CASE_ID,
        rail: {
          ...GUARDIANSHIP_STEPS.rail,
          decisions: [
            {
              step: 'application',
              label: 'Application',
              outcome: 'approved',
              at: '2026-09-05T10:00:00Z',
              by: 'SYN Supervisor',
              note: null,
            },
            {
              step: 'application',
              label: 'Application',
              outcome: 'denied',
              at: '2026-09-03T10:00:00Z',
              by: 'SYN Supervisor',
              note: 'SYN: add the director date.',
            },
          ],
        },
      },
    }),
  );
  await page.goto(AT);
  await expect(step(page).getByText('Approval status: Approved')).toBeVisible();
  const toggle = page.getByRole('button', { name: 'Show guardianship at a glance' });
  if (await toggle.isVisible()) await toggle.click();
  const card = page.getByRole('complementary').getByRole('region', { name: 'Approval history' });
  await expect(card.getByText('Denied')).toBeVisible();
  await expect(card.getByText('Reason: SYN: add the director date.')).toBeVisible();
  await expectAccessible(page);
});
