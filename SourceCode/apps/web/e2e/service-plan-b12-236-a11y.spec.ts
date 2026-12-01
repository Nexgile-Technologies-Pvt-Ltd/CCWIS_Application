import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import {
  B12_CODES,
  EARLIER_ID,
  EARLIER_PLAN_VIEW,
  PLAN_HISTORY,
  SERVICE_CASE_B12,
  SERVICE_CASE_B12_PENDING,
} from './fixtures-service-plan-236';
import { mockApi } from './mock-api';

/**
 * Increment 236 (out-of-home spec part B, B12; part A OOH-38, OOH-40): the service plan tab. The
 * plans grid and SELECT PLAN, the plan card (goal progress %, Total / Achieved / Not Achieved / In
 * Progress, Delete, Import Close Plan, Service Plan Versions, History, the 6-monthly review), the
 * candidacy grid with the CANS banner, the Family First text and the automatic age reason, the goal
 * instruction, ADD OBJECTIVE with needs, strengths and status, the action fields and grid, the
 * versions grid (documents, signatures, the paper plane and the routing grid), the supervisor's
 * approve / reject, and Create New Service Plan Version with Restricted / UnRestricted. Zero WCAG
 * 2.2 AA violations at every configured width. Synthetic data only.
 */
const SYNTHETIC_PDF = Buffer.from('%PDF-1.4\n%SYN\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

async function planApi(page: Page, view: unknown) {
  await mockApi(page);
  // Registered after mockApi, so these win for their paths.
  for (const [table, values] of Object.entries(B12_CODES))
    await page.route(`**/api/v1/config/code-tables/${table}/values`, (route) =>
      route.fulfill({ json: values }),
    );
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_OPEN.id}`, (route) =>
    route.fulfill({ json: view }),
  );
  await page.route('**/api/v1/users?capability=casework.case.approve', (route) =>
    route.fulfill({
      json: [
        {
          id: 'syn-sup-0236',
          displayName: 'SYN Supervisor Park',
          unit: 'SYN Unit North',
          roles: ['Supervisor'],
        },
      ],
    }),
  );
  await page.route(`**/api/v1/casework/plans/${EARLIER_ID}/view`, (route) =>
    route.fulfill({ json: EARLIER_PLAN_VIEW }),
  );
  await page.route('**/api/v1/casework/plans/*/history', (route) => route.fulfill({ json: PLAN_HISTORY }));
  await page.route('**/api/v1/casework/plans/*/documents/*', (route) =>
    route.fulfill({
      body: SYNTHETIC_PDF,
      contentType: 'application/pdf',
      headers: { 'content-disposition': 'attachment; filename="in-home-service-plan-SYN.pdf"' },
    }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Service plan' }).click();
}

test('B12: the plans grid, the plan card with progress, History and Import Close Plan', async ({ page }) => {
  await planApi(page, SERVICE_CASE_B12);
  const grid = page.getByRole('table', { name: 'Service plans' });
  for (const h of [
    'Select plan',
    'Service plan',
    'Effective date',
    'End date',
    'Supervisor approval date',
    'Action',
  ])
    await expect(grid.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
  await expect(grid.getByRole('row')).toHaveCount(3);
  await expect(page.getByRole('radio', { name: 'Select SYN Family Service Plan' })).toBeChecked();
  await expect(page.getByRole('heading', { name: 'SYN Family Service Plan', level: 3 })).toBeVisible();
  await expect(page.getByLabel('Goal progress')).toHaveAttribute('value', '0');
  const tiles = page.getByRole('list', { name: 'Goals by status' });
  for (const t of ['Total', 'Achieved', 'Not Achieved', 'In Progress']) await expect(tiles).toContainText(t);
  await expect(page.getByRole('button', { name: /^Delete SYN Family Service Plan/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Service plan versions', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await page.getByRole('button', { name: 'History', exact: true }).first().click();
  await expect(page.getByRole('table', { name: 'History' })).toContainText('Version created');
  // Demo validation video 3 (C-296, D-28): Import and Close Plan are separate actions; a draft plan
  // can be imported into, not closed.
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByLabel('Closed plan', { exact: true })).toContainText(
    'SYN Earlier Family Service Plan',
  );
  await expect(page.getByRole('button', { name: 'Close plan' })).toHaveCount(0);
  await expectAccessible(page);
  // Service Plan Versions hides and shows the versions grid.
  await page.getByRole('button', { name: 'Service plan versions', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Service plan versions' })).toHaveCount(0);
});

/** Demo validation video 3: the current plan approved and still running (Close Plan offered). */
const SERVICE_CASE_B12_APPROVED = {
  ...SERVICE_CASE_B12,
  plan: { ...SERVICE_CASE_B12.plan, status: 'approved' },
  servicePlans: SERVICE_CASE_B12.servicePlans.map((r, i) => (i === 0 ? { ...r, status: 'approved' } : r)),
};

test('video 3 (C-296, D-28): Close Plan ends the approved, running plan after a confirmation', async ({
  page,
}) => {
  await planApi(page, SERVICE_CASE_B12_APPROVED);
  const closed: string[] = [];
  await page.route('**/api/v1/casework/plans/*/close', (route) => {
    closed.push(route.request().url());
    return route.fulfill({ json: { id: 'syn', endOn: '2026-11-06' } });
  });
  // An approved plan is not open for changes: no Delete and no Import, but Close Plan.
  await expect(page.getByRole('button', { name: /^Delete SYN Family Service Plan/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close plan' }).click();
  const confirm = page.getByRole('form', { name: 'Close Plan' });
  await expect(confirm).toContainText('Its end date becomes today');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  expect(closed).toHaveLength(0);
  await page.getByRole('button', { name: 'Close plan' }).click();
  await confirm.getByRole('button', { name: 'Close the plan' }).click();
  await expect(page.getByText('Service plan closed.')).toBeVisible();
  expect(closed).toHaveLength(1);
  await expectAccessible(page);
});

test('B12: SELECT PLAN reads the earlier plan; its review is overdue', async ({ page }) => {
  await planApi(page, SERVICE_CASE_B12);
  await page.getByRole('radio', { name: 'Select SYN Earlier Family Service Plan' }).check();
  await expect(
    page.getByRole('heading', { name: 'SYN Earlier Family Service Plan', level: 3 }),
  ).toBeVisible();
  await expect(page.getByLabel('Goal progress')).toHaveAttribute('value', '50');
  await expect(page.getByText(/Overdue: the 6-monthly review was due/)).toBeVisible();
  await expect(
    page.getByRole('table', { name: 'Service plan versions' }).getByText('Restricted'),
  ).toBeVisible();
  // Approved and ended: no Delete; a new version may be created, with Restricted / UnRestricted.
  await expect(page.getByRole('button', { name: /^Delete SYN Earlier/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Create new service plan version' }).click();
  await expect(page.getByRole('heading', { name: 'Version generation filters' })).toBeVisible();
  await expect(page.getByRole('group', { name: /^Select Persons Benefiting/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'UnRestricted' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Restricted', exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('B12: the candidacy grid, the age reason, the goals, objectives and actions', async ({ page }) => {
  await planApi(page, SERVICE_CASE_B12);
  await expect(page.getByText('Please fill CANS-F/CANS assessment')).toBeVisible();
  await expect(
    page.getByText(/^Does the child\/youth have identified needs .* Answer Y or N$/),
  ).toBeVisible();
  await expect(
    page.getByText(/^Family First prevention services are the appropriate course of action/),
  ).toBeVisible();
  for (const h of [
    'ID',
    'Child Name',
    'Determination',
    'Candidacy Determination Criteria',
    'EBP Referral Made?',
    'Reason',
  ])
    await expect(
      page.getByRole('columnheader', { name: new RegExp(`^${h.replace('?', '\\?')}`) }).first(),
    ).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Juvenile services involvement' })).toBeVisible();
  await expect(page.getByText('Youth Not Eligibility based on Age')).toBeVisible();
  await expect(page.getByLabel(/^Date of Eligibility/)).toBeVisible();
  await expect(
    page.getByText(
      'Please select a GOAL and click save icon. Then enter the relevant OBJECTIVE information and click Save. Lastly enter the ACTION details and click Save.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save goal', exact: true })).toBeDisabled();
  // ADD OBJECTIVE: text, Related Needs, Related Strengths and Status.
  await page.getByRole('button', { name: /^Add objective/ }).click();
  const objective = page.getByRole('group', { name: /^New objective under/ });
  await expect(objective.getByRole('group', { name: 'Related Needs' })).toContainText('Parenting skills');
  await expect(objective.getByRole('group', { name: 'Related Strengths' })).toContainText('Motivated');
  await expect(objective.getByLabel(/^Status/)).toContainText('Not Achieved');
  // The action fields and grid.
  const action = page.getByRole('group', { name: /^New action under/ });
  for (const l of [/^Action Name/, /^Person Responsible/, /^Start Date/, /^End Date/, /^Status/, /^Comments/])
    await expect(action.getByLabel(l)).toBeVisible();
  await expect(action.getByLabel(/^Person Responsible/)).toContainText('Caseworker: SYN Admin One');
  const actions = page.getByRole('table', { name: /^Actions under/ });
  for (const h of [
    'Action Name',
    'Person Benefiting',
    'Person Responsible',
    'Start Date',
    'End Date',
    'Action Status',
    'Comments',
    'Action',
  ])
    await expect(actions.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('B12: the versions grid, documents and the routing grid behind the paper plane', async ({ page }) => {
  await planApi(page, SERVICE_CASE_B12);
  const versions = page.getByRole('table', { name: 'Service plan versions' });
  for (const h of ['Version Name', 'Persons Benefiting', 'Documents', 'Signatures', 'Status', 'Actions'])
    await expect(versions.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
  await expect(versions.getByRole('rowheader', { name: /^SPLAN- \d{2}\/\d{2}\/\d{4}/ })).toBeVisible();
  const download = page.waitForEvent('download');
  await versions.getByRole('button', { name: /^In-Home document of SPLAN-/ }).click();
  expect((await download).suggestedFilename()).toBe('in-home-service-plan-SYN.pdf');
  await expect(versions.getByRole('button', { name: /^Out-of-Home document of SPLAN-/ })).toBeVisible();
  await versions.getByRole('button', { name: /^View signatures on SPLAN-/ }).click();
  await expect(versions.getByText(/^SYN Parent · /)).toBeVisible();
  await expect(versions.getByRole('button', { name: /^Capture signatures on SPLAN-/ })).toBeVisible();
  await page.getByRole('button', { name: /^Send SPLAN- .* to supervisor$/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Send to supervisor' });
  for (const h of ['Name', 'Zip code', 'Type of worker', 'Unit'])
    await expect(dialog.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
  await expect(dialog.getByRole('row', { name: /SYN Supervisor Park/ })).toContainText('SYN Unit North');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByText('Choose a supervisor.')).toBeVisible();
  await expectAccessible(page);
});

test('B12: the supervisor approves or rejects the version on the row', async ({ page }) => {
  await planApi(page, SERVICE_CASE_B12_PENDING);
  const versions = page.getByRole('table', { name: 'Service plan versions' });
  await expect(versions.getByRole('button', { name: /^Approve SPLAN-/ })).toBeVisible();
  await versions.getByRole('button', { name: /^Reject SPLAN-/ }).click();
  const reject = page.getByRole('form', { name: /^Reject SPLAN-/ });
  await expect(reject.getByRole('button', { name: 'Reject' })).toBeDisabled();
  await reject.getByLabel(/^Reason/).fill('SYN: add the school goal');
  await expect(reject.getByRole('button', { name: 'Reject' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Record the signature' })).toBeVisible();
  await expectAccessible(page);
});

test('B12: ADD SERVICE PLAN asks the name with its hint', async ({ page }) => {
  await planApi(page, SERVICE_CASE_B12);
  await page.getByRole('button', { name: 'Add service plan' }).click();
  await expect(
    page.getByRole('form', { name: 'Add service plan' }).getByRole('textbox', { name: /^Service Plan Name/ }),
  ).toHaveAttribute('placeholder', 'Last Name Family Service Plan');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page.getByText('Please enter Service Plan Name (Format: Last Name Family Service Plan)'),
  ).toBeVisible();
  await expectAccessible(page);
});
