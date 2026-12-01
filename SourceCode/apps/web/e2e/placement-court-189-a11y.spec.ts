import { expect, test } from '@playwright/test';
import { GUARDIANSHIP_PLANNING } from './fixtures-adoption';
import { courtView } from './fixtures-court';
import { CASE, PERSONS } from './fixtures-cps-ir';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { startPlacement } from './fixtures-ooh-228';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** UI refinement 2026-11-17: the Court parts are tabs; open one by its name. */
const courtTab = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('tab', { name: new RegExp('^' + name) }).click();

/**
 * Increment 189 (WP3): the removal's audit log (OOH-6), the CJAMS Search Provider (OOH-28), the
 * SDM screening and intake documents read through (CC-10), the petition details (ADP-9), the court
 * case number per client (ADP-10), the TPR child card (ADP-12), the Break the Link details
 * (ADP-29), the disclosure checklist extras (GAP-14) and the CPS ribbon's Related cases (CC-13).
 * Zero WCAG 2.1 AA violations. Synthetic fixtures only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const REMOVAL_ID = SERVICE_CASE_IN_CARE.removals[0]!.id;

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('removal: the audit log, the CJAMS Search Provider and the SDM screening of the reports', async ({
  page,
}) => {
  test.slow();
  await page.route(`**/api/v1/casework/cases/${CASE_ID}`, (route) =>
    route.fulfill({
      json: {
        ...SERVICE_CASE_IN_CARE,
        cpsRecords: SERVICE_CASE_IN_CARE.cpsRecords ?? { contacts: [], assessments: [] },
        sdmScreenings: [
          {
            reportId: CASE.report.id,
            reportNumber: 'SYN-R-0189',
            recorded: true,
            recommendedDecision: 'screen-in',
            decision: 'screen-in',
            pathway: 'investigation',
            responseHours: 24,
            decidedAt: '2026-10-01T12:00:00Z',
            items: [{ type: 'neglect', subtype: 'gn-supervision' }],
          },
        ],
      },
    }),
  );
  await page.route(`**/api/v1/casework/removals/${REMOVAL_ID}/audit-log`, (route) =>
    route.fulfill({
      json: [
        {
          at: '2026-10-02T15:00:00Z',
          by: 'SYN Supervisor',
          record: 'Removal',
          action: 'update',
          changes: [{ field: 'Status', from: 'submitted', to: 'in-care' }],
        },
      ],
    }),
  );
  await page.route(`**/api/v1/casework/removals/${REMOVAL_ID}/provider-search**`, (route) =>
    route.fulfill({
      json: [
        {
          providerId: 'syn-prv-search-1',
          externalId: 'SYN-PRV-S1',
          name: 'SYN Public Home Birch',
          type: 'foster-home',
          county: 'Demo County',
          address: '1 SYN Street, Demo City',
          available: 1,
          eligible: true,
          selectable: true,
          conditions: [],
        },
      ],
    }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  await page.getByText('Audit log').first().click();
  await expect(page.getByRole('cell', { name: 'SYN Supervisor' })).toBeVisible();
  // Increment 228: the search is reached from the Placement tab's + Add.
  await startPlacement(page, 'Avery Testcase');
  // Increment 243 (B6): Search Provider is the first step of the new placement.
  await expect(page.getByRole('group', { name: 'Search provider' })).toBeVisible();
  await page.getByLabel('Public', { exact: true }).check();
  await expect(page.getByLabel('First name')).toBeVisible();
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Select SYN Public Home Birch' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /SDM screening · report SYN-R-0189/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Intake documents · report SYN-R-0189/ })).toBeVisible();
  await expectAccessible(page);
});

test('court: the petition details, the court case number per client and the TPR child card', async ({
  page,
}) => {
  const view = courtView(CASE_ID, true);
  await page.route(`**/api/v1/court/cases/${CASE_ID}`, (route) =>
    route.fulfill({
      json: {
        ...view,
        members: [
          { id: PERSONS.child.id, name: 'Avery Testcase' },
          { id: PERSONS.parent.id, name: 'Jordan Testcase' },
        ],
        petitions: view.petitions.map((p) => ({
          ...p,
          otherClients: [{ id: PERSONS.parent.id, name: 'Jordan Testcase' }],
          details: { childAttorney: 'SYN Child Attorney', ldssAttorney: 'SYN Agency Attorney' },
        })),
        parentalRights: [
          {
            id: 'syn-tpr-1',
            childPersonId: PERSONS.child.id,
            parentPersonId: PERSONS.parent.id,
            childName: 'Avery Testcase',
            parentName: 'Jordan Testcase',
            status: 'terminated',
            effectiveOn: '2026-09-20',
            appealed: false,
            decision: 'granted',
          },
        ],
      },
    }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await page.getByRole('tab', { name: 'Court', exact: true }).click();
  // Increment 241 (§B2): the attorneys are petition grid columns; the court case number is chosen
  // from the case's court case numbers (the Court case numbers dialog), not typed per client.
  await expect(page.getByRole('cell', { name: 'SYN Child Attorney' }).first()).toBeVisible();
  await courtTab(page, 'Hearing Details');
  await page.getByLabel(/^Court petition \(required\)/).selectOption('pt1');
  await expect(page.getByLabel('Court case number', { exact: true })).toBeEnabled();
  await courtTab(page, 'TPR');
  const cards = page.getByRole('list', { name: 'TPR status of each child' });
  await expect(cards.getByText('Terminated', { exact: true })).toBeVisible();
  await courtTab(page, 'Petition Details');
  const forChild = page.getByRole('group', { name: 'Petition for child (required)' });
  await forChild.getByRole('checkbox', { name: 'Avery Testcase' }).check();
  // A child the petition is for is no longer offered as another client.
  const others = page.getByRole('group', { name: 'Other clients named on the petition' });
  await expect(others.getByRole('checkbox', { name: 'Avery Testcase' })).toHaveCount(0);
  await expect(others.getByRole('checkbox', { name: 'Jordan Testcase' })).toBeVisible();
  await expect(page.getByLabel("Child's attorney")).toBeVisible();
  await expectAccessible(page);
});

// Increment 283: the Break the link details (TPR dates, the pre-adoptive placement, the agreement date)
// moved to the adoption planning page's Break the link step (break-link-283-a11y.spec.ts).

test('guardianship: the disclosure checklist shows the provider ID, guardians, print and history', async ({
  page,
}) => {
  await page.route(`**/api/v1/casework/cases/${CASE_ID}/guardianships`, (route) =>
    route.fulfill({
      json: [
        {
          ...GUARDIANSHIP_PLANNING,
          disclosureInfo: {
            providerId: 'SYN-PRV-43',
            providerName: 'SYN Kin Home Willow',
            guardians: [{ position: 'primary', name: 'SYN Guardian Rowe', birthDate: '1975-04-02' }],
            enteredBy: 'SYN Caseworker',
            history: [
              { at: '2026-09-16T10:00:00Z', by: 'SYN Supervisor', event: 'Approved', note: null },
              { at: '2026-09-15T10:00:00Z', by: 'SYN Caseworker', event: 'Sent for approval', note: null },
            ],
          },
        },
      ],
    }),
  );
  // Increment 268: the disclosure checklist is the planning page's third step.
  await page.goto(`/app/casework/cases/${CASE_ID}/guardianship/${GUARDIANSHIP_PLANNING.id}/disclosure`);
  await expect(page.getByText('SYN-PRV-43 · SYN Kin Home Willow').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print the disclosure checklist' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Disclosure checklist history' })).toBeVisible();
  await expectAccessible(page);
});

test('CPS case: Related cases names the connected service case', async ({ page }) => {
  await page.route(`**/api/v1/investigation/cases/${CASE.id}`, (route) =>
    route.fulfill({
      json: {
        ...CASE,
        connectedServiceCase: { id: CASE_ID, caseNumber: SERVICE_CASE_IN_CARE.caseNumber, status: 'open' },
      },
    }),
  );
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByText(/Related cases \(/).click();
  await expect(page.getByText('Connected service case:')).toBeVisible();
  await expectAccessible(page);
});
