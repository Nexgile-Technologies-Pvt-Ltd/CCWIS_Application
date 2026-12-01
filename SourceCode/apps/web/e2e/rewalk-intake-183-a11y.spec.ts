import { expect, test } from '@playwright/test';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { REPORT_PENDING } from './fixtures-cps-ir';
import { ROA_DRAFT } from './fixtures-info-referral';
import { PERSON_PROFILE } from './fixtures-person';
import { SAFE_CARE_PLAN_V2, SEN_CASE } from './fixtures-sen';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';
import { pickSection } from './sub-sections';

/**
 * Increment 183 (re-walk reopens, intake): ROA-20 the in-state ROA state when the agency's own
 * state is not set; ROH-25 the case SDM and Social History tabs; SEN-30/SEN-34 the Plan of Safe Care
 * e-mail, newborn address and Section V summary; SEN-8 Active/Historic on the read-only profile.
 * Zero WCAG 2.1 AA violations. Synthetic fixtures only.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

const NOT_SET =
  "Not set: your agency's own state is not set. An administrator sets it (intake.roa-settings, home-state) before an in-state ROA CPS request can be submitted.";

test('ROA-20: an unset own state reads "Not set" and the checklist says why', async ({ page }) => {
  await page.route(`**/api/v1/intake/reports/${ROA_DRAFT.id}`, (route) =>
    route.fulfill({
      json: {
        ...ROA_DRAFT,
        detailsContext: { 'roa.homeState': NOT_SET },
        submitChecks: [
          {
            key: 'details-recorded',
            label: 'Request details recorded',
            met: false,
            detail: NOT_SET.replace('Not set: ', 'ROA state: '),
          },
        ],
      },
    }),
  );
  await page.goto(`/app/intake/reports/${ROA_DRAFT.id}?step=request`);
  await expect(page.getByLabel('ROA state')).toHaveValue(NOT_SET);
  await expectAccessible(page);
});

const ROH_CASE = {
  ...SERVICE_CASE_OPEN,
  caseLabel: 'Risk of harm service case',
  reportId: REPORT_PENDING.id,
  tabs: ['relationships', 'contacts', 'sdm', 'plan', 'social-history', 'safe-care', 'closure'],
  isFamilyWorker: true,
  records: [
    {
      id: 'syn-sh-1',
      kind: 'casework.social-history',
      formKey: 'casework.social-history',
      answers: {
        child: SERVICE_CASE_OPEN.members[0]!.personId,
        placement: 'SYN what happened.',
        familyHistory: 'SYN family history.',
        childDescription: 'SYN child on entry.',
      },
      completedAt: '2026-11-01T10:00:00Z',
      completedBy: 'syn-user-cw',
    },
  ],
};
const SOCIAL_HISTORY_FORM = {
  definition: {
    key: 'casework.social-history',
    // Increment 247: v2, one per child, under its sub-sections (the sections with an icon).
    version: 2,
    sections: [
      {
        key: 'record',
        label: 'Child',
        fields: [{ key: 'child', label: 'Child', type: 'select', codeTable: 'case-persons', required: true }],
      },
      {
        key: 'necessitate-placement',
        label: 'Necessitate Placement',
        icon: 'home',
        fields: [{ key: 'placement', label: 'Describe What Happened', type: 'textarea', required: true }],
      },
      {
        key: 'family-history',
        label: 'Family History',
        icon: 'groups',
        fields: [{ key: 'familyHistory', label: 'Family History', type: 'textarea', required: true }],
      },
      {
        key: 'child-description',
        label: 'Description of Child on entry',
        icon: 'person',
        fields: [
          {
            key: 'childDescription',
            label: 'Description of child on entry',
            type: 'textarea',
            required: true,
          },
        ],
      },
    ],
  },
  version: 2,
};

test('ROH-25: the case SDM (read-only) and Social History tabs', async ({ page }) => {
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_OPEN.id}`, (route) =>
    route.fulfill({ json: ROH_CASE }),
  );
  await page.route('**/api/v1/work/forms/casework.social-history', (route) =>
    route.fulfill({ json: SOCIAL_HISTORY_FORM }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  const tabs = page.getByRole('tablist', { name: 'Case sections' }).getByRole('tab');
  // The numbered section menu (increment 253) shows the step number before the name.
  await expect(tabs.nth(3)).toHaveText(/^\d*SDM$/);
  await page.getByRole('tab', { name: 'SDM', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Screening tool questions' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Save/ })).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'Social history', exact: true }).click();
  // Increment 247: one social history per child, under its sub-sections, with SAVE / CANCEL.
  await expect(page.getByText('Current record recorded')).toBeVisible();
  await pickSection(page, 'tab', { name: 'Family History', exact: true });
  await expect(page.getByRole('textbox', { name: /Family History/ })).toHaveValue('SYN family history.');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('SEN-30, SEN-34: Section I e-mail and address filled; Section V summarises I to IV', async ({
  page,
}) => {
  await page.route(`**/api/v1/casework/cases/${SEN_CASE.id}/safe-care-plans`, (route) =>
    route.fulfill({ json: [SAFE_CARE_PLAN_V2] }),
  );
  await page.goto(`/app/casework/cases/${SEN_CASE.id}`);
  await page.getByRole('tab', { name: 'Plan of Safe Care' }).click();
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('syn-case-worker@example.test');
  await expect(page.getByLabel(/Address/).first()).toHaveValue('1 SYN Lane, Synville');
  const summary = page.locator('.guidance').filter({ hasText: 'Section I: Local agency worker and newborn' });
  await expect(
    summary.getByText("Section I: Local agency worker and newborn: Local agency worker's name"),
  ).toBeVisible();
  await expect(summary.getByText('SYN Newborn · 1 SYN Lane, Synville')).toBeVisible();
  await expectAccessible(page);
});

test('SEN-8: the read-only profile says Active or Historic Substance Exposed Newborn', async ({ page }) => {
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/profile`, (route) =>
    route.fulfill({
      json: {
        ...PERSON_PROFILE,
        substanceExposedNewborn: true,
        senStatus: { status: 'historic', flaggedOn: '2026-01-02' },
      },
    }),
  );
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await expect(page.getByText('Historic Substance Exposed Newborn')).toBeVisible();
  await expectAccessible(page);
});
