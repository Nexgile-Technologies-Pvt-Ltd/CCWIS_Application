import { expect, type Page, test } from '@playwright/test';
import { PERSONS } from './fixtures-cps-ir';
import { PERSON_PROFILE, PERSON_RECORD_MOCKS } from './fixtures-person';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { placementTab } from './fixtures-ooh-228';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 229 (OOH-D-37, 42, 43, 45, 47; spec part B, B7): the per-child living arrangement grid
 * with Address and Action columns and the approval trail; edit in Review; edit and send again after
 * a return; the B7 labels and hospital fields; the health passport; the approver's message; the
 * out-of-home rule on the person profile. Zero WCAG 2.1 AA violations at every project width.
 * Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const LA_ID = 'la1';
type Removal = (typeof SERVICE_CASE_IN_CARE.removals)[number];

/** The in-care case with its runaway arrangement in the given state and the child named on it. */
function caseWith(status: 'submitted' | 'returned') {
  return {
    ...SERVICE_CASE_IN_CARE,
    removals: SERVICE_CASE_IN_CARE.removals.map((r: Removal) => ({
      ...r,
      livingArrangements: r.livingArrangements.map((a) => ({
        ...a,
        version: 3,
        childPersonId: PERSONS.child.id,
        status,
        statusLabel: status === 'returned' ? 'Returned' : 'Review',
        decisionNote: status === 'returned' ? 'SYN: the start time is wrong' : null,
        name: 'SYN Caregiver Rowan',
        address: '2 SYN Lane, XX 00002',
        details: { luggage: { had: 'yes' } },
      })),
    })),
  };
}

async function openRemovalTab(page: Page, status: 'submitted' | 'returned'): Promise<void> {
  await mockApi(page);
  await page.route(`**/api/v1/casework/cases/${CASE_ID}`, (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: caseWith(status) }) : route.fallback(),
  );
  await page.route(`**/api/v1/approvals/subjects/casework.living-arrangement/${LA_ID}/trail`, (route) =>
    route.fulfill({
      json: [
        {
          id: 'SYN-TRAIL-1',
          kind: 'casework.living-arrangement',
          title: 'Living arrangement · SVC-26-00003',
          status: 'returned',
          requestedAt: '2026-11-03T14:00:00Z',
          requestedByName: 'SYN Worker Ash',
          assignedToName: null,
          decidedAt: '2026-11-03T15:00:00Z',
          decidedByName: 'SYN Supervisor Birch',
          justification: 'runaway',
          note: 'SYN: the start time is wrong',
        },
      ],
    }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  // Increment 228: living arrangements sit on the Placement sub-tab.
  await placementTab(page);
}

test('OOH-D-43: the per-child grid with Address and Action, the approval trail, edit in Review', async ({
  page,
}) => {
  await openRemovalTab(page, 'submitted');
  const region = page.getByRole('region', { name: 'Living arrangements of Avery Testcase', exact: true });
  await expect(region).toHaveAttribute('tabindex', '0');
  const grid = region.getByRole('table', { name: 'Living arrangements of Avery Testcase', exact: true });
  for (const header of ['Type', 'Name', 'Address', 'Start', 'End', 'Status', 'Action'])
    await expect(grid.getByRole('columnheader', { name: header, exact: true })).toBeVisible();
  const row = grid.getByRole('row').filter({ hasText: 'Runaway or missing' });
  await expect(row).toContainText('SYN Caregiver Rowan');
  await expect(row).toContainText('2 SYN Lane, XX 00002');
  await expect(row).toContainText('Review');
  await expect(row.getByRole('button', { name: /^Send again unchanged/ })).toHaveCount(0);
  // The approval trail of the arrangement opens under the grid.
  const trailButton = row.getByRole('button', { name: /^Approval trail: Runaway or missing/ });
  await trailButton.click();
  await expect(trailButton).toHaveAttribute('aria-expanded', 'true');
  await expect(
    page.getByRole('table', { name: /^Approval trail of the Runaway or missing arrangement/ }),
  ).toContainText('SYN Supervisor Birch');
  // Edit while in Review: the form is filled, the child cannot change, Save sends a PUT with If-Match.
  let sent: { body: Record<string, unknown>; ifMatch: string | undefined } | null = null;
  await page.route(`**/api/v1/casework/living-arrangements/${LA_ID}`, async (route) => {
    sent = { body: route.request().postDataJSON(), ifMatch: route.request().headers()['if-match'] };
    await route.fulfill({
      json: { ...caseWith('submitted').removals[0]!.livingArrangements[0], version: 4 },
    });
  });
  await row.getByRole('button', { name: /^Edit: Runaway or missing/ }).click();
  const form = page.getByRole('group', { name: 'Edit the living arrangement: Runaway or missing' });
  await expect(form.getByLabel(/^Child/)).toBeDisabled();
  await expect(form.getByLabel(/^Type/)).toHaveValue('runaway');
  await expect(form.getByLabel(/^Start Date/)).toBeVisible();
  await expect(form.getByLabel(/^Start Time/)).toBeVisible();
  await expect(form.getByRole('button', { name: 'Save and send again for approval' })).toHaveCount(0);
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Save the changes' }).click();
  await expect.poll(() => sent?.ifMatch).toBe('3');
  expect(sent!.body).toMatchObject({ type: 'runaway', details: { luggage: { had: 'yes' } } });
  expect(sent!.body).not.toHaveProperty('childPersonId');
  // The health passport: the B7 grid and form.
  const passports = page.getByRole('table', { name: 'Health passports' });
  for (const header of ["Child's placement", 'Provided?', 'Date'])
    await expect(passports.getByRole('columnheader', { name: header, exact: true })).toBeVisible();
  const hp = page.getByRole('group', { name: 'Record the health passport' });
  await expect(hp.getByLabel(/^Select Child's placement\/living arrangement/)).toBeVisible();
  await expect(
    hp.getByRole('group', { name: /Health Passport Provided to Child's Caregiver\?/ }),
  ).toBeVisible();
  await expect(hp.getByLabel(/^Date/)).toBeVisible();
});

test('OOH-D-42: a returned arrangement is edited and sent again', async ({ page }) => {
  await openRemovalTab(page, 'returned');
  const row = page
    .getByRole('table', { name: 'Living arrangements of Avery Testcase', exact: true })
    .getByRole('row')
    .filter({ hasText: 'Runaway or missing' });
  await expect(row).toContainText('Returned');
  await expect(row).toContainText('SYN: the start time is wrong');
  const calls: string[] = [];
  await page.route(`**/api/v1/casework/living-arrangements/${LA_ID}**`, async (route) => {
    calls.push(
      `${route.request().method()} ${new URL(route.request().url()).pathname} ${route.request().headers()['if-match']}`,
    );
    await route.fulfill({
      status: route.request().method() === 'PUT' ? 200 : 201,
      json: { ...caseWith('returned').removals[0]!.livingArrangements[0], version: 4 },
    });
  });
  await row.getByRole('button', { name: /^Edit and send again: Runaway or missing/ }).click();
  const form = page.getByRole('group', { name: 'Edit the living arrangement: Runaway or missing' });
  await expect(form.getByText('Returned by the supervisor: SYN: the start time is wrong')).toBeVisible();
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Save and send again for approval' }).click();
  await expect
    .poll(() => calls)
    .toEqual([
      `PUT /api/v1/casework/living-arrangements/${LA_ID} 3`,
      `POST /api/v1/casework/living-arrangements/${LA_ID}/resubmit 4`,
    ]);
});

test('B7 and OOH-D-45: the type list label, the hospital fields, discharge lists and the counter', async ({
  page,
}) => {
  await openRemovalTab(page, 'submitted');
  const form = page.getByRole('group', { name: 'Create a living arrangement' });
  await form.getByLabel(/^Type/).selectOption('er-medical');
  const hospital = form.getByRole('group', { name: 'Hospitalization' });
  await expect(hospital.getByLabel(/^Name of the Hospital/)).toBeVisible();
  await expect(hospital.getByLabel('Hospital Phone Number', { exact: true })).toBeVisible();
  await expect(hospital.getByLabel(/^Reason for Hospitalization/)).toBeVisible();
  await expect(
    hospital.getByRole('combobox', { name: 'Discharge recommendation from the hospital' }),
  ).toBeVisible();
  await expect(hospital.getByRole('combobox', { name: 'Actual placement after discharge' })).toBeVisible();
  await expect(hospital.getByText('Remaining: 280')).toBeVisible();
  await hospital.getByLabel(/^Details/).fill('SYN details');
  await expect(hospital.getByText('Remaining: 269')).toBeVisible();
  const overstay = hospital.getByRole('group', { name: /^Overstay/ });
  await overstay.getByLabel('Yes').check();
  await expect(hospital.getByLabel(/^Reason for Overstay/)).toBeVisible();
  // The new-luggage question follows only a "No".
  const luggage = form.getByRole('group', { name: /luggage at the time of their living arrangement/ });
  await expect(form.getByRole('group', { name: /new luggage purchased/ })).toHaveCount(0);
  await luggage.getByLabel('No').check();
  await expect(form.getByRole('group', { name: /new luggage purchased/ })).toBeVisible();
  await expectAccessible(page);
});

test('OOH-D-47: the approver is told to check the Hospitalization tab', async ({ page }) => {
  await mockApi(page);
  const item = {
    id: 'ap-la-229',
    version: 0,
    kind: 'casework.living-arrangement',
    title: 'Living arrangement · SVC-26-00003',
    summary: 'er-medical',
    submittedAt: '2026-11-04T14:00:00Z',
    dueAt: '2026-11-06T14:00:00Z',
    ownSubmission: false,
    link: `/app/casework/cases/${CASE_ID}`,
    group: 'casework',
    event: 'Living arrangement review',
    submittedByName: 'SYN Case Worker',
    assignedTo: null,
    assignedToMe: false,
    assignedToName: null,
  };
  await page.route('**/api/v1/work/approvals', (route) => route.fulfill({ json: [item] }));
  await page.route('**/api/v1/work/approvals/ap-la-229/decide', (route) =>
    route.fulfill({
      status: 201,
      json: {
        id: item.id,
        status: 'approved',
        message:
          'Please check the Hospitalization tab, found on the Person Profile → Health tab → Hospitalization sub tab, and ensure all information is filled out accurately.',
        link: { path: `/app/persons/${PERSONS.child.id}`, query: { section: 'hospitalization' } },
      },
    }),
  );
  await page.goto('/app/work/approvals');
  await page.getByRole('button', { name: 'Approve Living arrangement · SVC-26-00003' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText(/Person Profile → Health tab → Hospitalization sub tab/)).toBeVisible();
  const link = page.getByRole('link', { name: 'Open the child’s Hospitalization tab' });
  await expect(link).toHaveAttribute('href', `/app/persons/${PERSONS.child.id}?section=hospitalization`);
  await expectAccessible(page);
});

test('the out-of-home rule: the profile points to the service case instead of adding', async ({ page }) => {
  await mockApi(page);
  const records = `/persons/${PERSON_PROFILE.id}/records`;
  await page.route(`**/api/v1${records}`, (route) =>
    route.fulfill({
      json: { ...(PERSON_RECORD_MOCKS[records] as object), livingArrangementCase: CASE_ID },
    }),
  );
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await page.getByRole('tab', { name: 'Living arrangement' }).click();
  await expect(page.getByText(/This child has an Out of Home program/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the Removal and placement tab' })).toHaveAttribute(
    'href',
    `/app/casework/cases/${CASE_ID}?tab=removal`,
  );
  await expect(page.getByRole('button', { name: 'Add living arrangement' })).toHaveCount(0);
  await expectAccessible(page);
});
