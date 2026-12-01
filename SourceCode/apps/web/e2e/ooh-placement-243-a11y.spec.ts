import { expect, type Page, test } from '@playwright/test';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { OOH_228_CASE, PLACEMENT_REMINDERS, startPlacement } from './fixtures-ooh-228';
import {
  BIRCH_DETAILS,
  CATEGORY_INFO,
  KIN_NOT_APPROVED,
  LOCATIONS,
  PLACEMENT_APPROVAL,
  PLACEMENT_REVIEW,
  PROVIDER_CATEGORIES,
  SEARCH_ROWS,
  VACANCY,
} from './fixtures-ooh-243';
import { PERSON_PROFILE, PERSON_RECORD_MOCKS } from './fixtures-person';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 243 (spec part A OOH-26 to 31; spec part B, B6): the categories panel, Search Provider
 * with Clear, the B6 results grid, View map disabled with its reason, Back to search and Next; the
 * Add Provider form (PLACEMENT DETAILS with the outside-jurisdiction check box and the automatic
 * referral date, RESPONSE, PLACEMENT ENTRY, LUGGAGE, the B6 messages); the supervisor's Placement
 * review; the exit's End Date and End Time; the Person tab guard. Zero WCAG 2.2 AA violations on
 * every project. Synthetic data only.
 */
test.describe.configure({ timeout: 90_000 });

const code = (page: Page, table: string, values: unknown) =>
  page.route(`**/api/v1/config/code-tables/${table}/values`, (route) => route.fulfill({ json: values }));

async function setUp(page: Page): Promise<{ bodies: unknown[]; status: number[] }> {
  const bodies: unknown[] = [];
  const status = [201];
  await mockApi(page);
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}`, (route) =>
    route.fulfill({ json: OOH_228_CASE }),
  );
  await code(page, 'placement-reminder', PLACEMENT_REMINDERS);
  await code(page, 'placement-category-info', CATEGORY_INFO);
  await code(page, 'placement-provider-category', PROVIDER_CATEGORIES);
  await code(page, 'placement-location', LOCATIONS);
  await page.route('**/api/v1/approvals/subjects/**', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/casework/removals/*/provider-search**', (route) => {
    const url = new URL(route.request().url());
    return url.pathname.endsWith('/provider-search')
      ? route.fulfill({ json: SEARCH_ROWS })
      : route.fulfill({ json: BIRCH_DETAILS });
  });
  await page.route('**/api/v1/casework/removals/*/placements', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    bodies.push(route.request().postDataJSON());
    const s = status.shift() ?? 201;
    if (s === 201) return route.fulfill({ status: 201, json: { id: 'syn-new-placement' } });
    if (s === 422)
      return route.fulfill({
        status: 422,
        json: { message: VACANCY, details: [{ field: 'providerId', code: 'NO_CAPACITY', message: VACANCY }] },
      });
    return route.fulfill({ status: 500, json: { message: 'internal' } });
  });
  return { bodies, status };
}

const openCase = async (page: Page) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  await startPlacement(page, 'Avery Testcase');
};

/** Search Public, select Birch and Next: the Add Provider form. */
const toForm = async (page: Page) => {
  await page.getByLabel('Public', { exact: true }).check();
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('radio', { name: 'Select SYN Foster Home Birch' }).check();
  await page.getByRole('button', { name: 'Next' }).click();
  return page.getByRole('group', { name: 'Create a placement for Avery Testcase' });
};

test('the categories panel, Search Provider, the B6 results grid and Next', async ({ page }) => {
  await setUp(page);
  await openCase(page);
  const panel = page.getByRole('complementary', { name: 'Placement categories' });
  await expect(panel.getByRole('listitem')).toHaveText(CATEGORY_INFO.map((c) => c.label));
  const search = page.getByRole('group', { name: 'Search provider' });
  for (const label of [
    'First name',
    'Middle name',
    'Last name',
    'Child characteristics',
    'Placement structure',
    'Agency office',
    'Bundled placement services',
    'Zip code',
    'Provider ID',
    'Youngest',
    'Oldest',
    'Gender',
    'Choose age',
  ])
    await expect(search.getByLabel(label, { exact: true })).toBeVisible();
  await expect(search.getByText(/Public: kinship homes and agency resource homes/)).toBeVisible();
  // Clear empties the criteria.
  await search.getByLabel('Zip code').fill('55555');
  await search.getByRole('button', { name: 'Clear' }).click();
  await expect(search.getByLabel('Zip code')).toHaveValue('');
  await expect(search.getByRole('button', { name: 'Search', exact: true })).toBeDisabled();
  await expectAccessible(page);

  await search.getByLabel('Private', { exact: true }).check();
  await expect(search.getByLabel('Provider name')).toBeVisible();
  await search.getByRole('button', { name: 'Search', exact: true }).click();
  const results = page.getByRole('region', { name: 'Search results' });
  await expect(results.getByRole('columnheader')).toHaveText([
    'Select',
    'Provider ID',
    'Provider name',
    'Program name',
    'Preferred',
    'Vacancy',
    'Placement structure',
    'Provider category',
    'Action',
  ]);
  await expect(page.getByRole('heading', { name: 'Search results' })).toBeFocused();
  // The vacancy and kinship messages, word for word; those rows cannot be selected.
  await expect(results.getByText(VACANCY, { exact: true })).toBeVisible();
  await expect(results.getByText(KIN_NOT_APPROVED, { exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Select SYN Foster Home Full' })).toBeDisabled();
  await expect(page.getByRole('radio', { name: 'Select SYN Kinship Home Rowan' })).toBeDisabled();
  const birch = results.getByRole('row', { name: /SYN Foster Home Birch/ });
  await expect(birch.getByRole('cell')).toContainText([
    '',
    'SYN-PRV-002',
    'SYN Resource Program',
    'Yes',
    '2',
    'Regular Foster Care',
    'Resource home',
  ]);
  // View map is disabled, and says why.
  await expect(page.getByRole('button', { name: 'View map' })).toBeDisabled();
  await expect(page.getByText('The map is not available yet: it needs a map service.')).toBeVisible();
  await results.getByRole('button', { name: 'View SYN Foster Home Birch' }).click();
  await expect(results.getByText('SYN North Office')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  await page.getByRole('radio', { name: 'Select SYN Foster Home Birch' }).check();
  await expectAccessible(page);

  // Back to search shows the criteria, values kept.
  await page.getByRole('button', { name: 'Back to search' }).click();
  await expect(search.getByLabel('Private', { exact: true })).toBeChecked();
  await search.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('radio', { name: 'Select SYN Foster Home Birch' }).check();
  await page.getByRole('button', { name: 'Next' }).click();
  const form = page.getByRole('group', { name: 'Create a placement for Avery Testcase' });
  await expect(form.getByRole('region', { name: 'Placement details' })).toContainText('SYN-PRV-002');
  await expect(search).toBeHidden();
  // BACK TO SEARCH RESULTS: the results as they were.
  await form.getByRole('button', { name: 'Back to search results' }).click();
  await expect(page.getByRole('radio', { name: 'Select SYN Foster Home Full' })).toBeVisible();
  await expect(form).toBeHidden();
});

test('Add Provider: the B6 parts, the messages and Send for approval', async ({ page }) => {
  const { bodies, status } = await setUp(page);
  status.splice(0, status.length, 500, 422, 201);
  await openCase(page);
  const form = await toForm(page);
  const block = form.getByRole('region', { name: 'Placement details' });
  for (const text of ['SYN-PRV-002', 'SYN Family Services', 'SYN Licensing Worker', '555-0100'])
    await expect(block.getByText(text, { exact: true })).toBeVisible();
  await expect(block.getByText('(automatic: the day the referral is sent)')).toBeVisible();
  // The structure comes from the provider; the rate category follows it.
  await expect(form.getByLabel(/^Placement structure/)).toHaveValue('regular-foster-care');
  await expect(form.getByText('Basic board rate (paid per day)')).toBeVisible();
  // The outside-jurisdiction check box opens where the placement is.
  await block.getByLabel('Child has been placed with a provider outside his/her jurisdiction').check();
  await expect(block.getByLabel(/^Where the placement is/)).toBeVisible();
  await expect(block.getByLabel(/^Where the placement is/).getByRole('option')).toHaveText([
    'Choose…',
    'In another state',
  ]);
  await block.getByLabel('Child has been placed with a provider outside his/her jurisdiction').uncheck();
  // The new-luggage question only after No.
  const newLuggage = form.getByRole('group', { name: 'Was new luggage provided at the time of their placement?' });
  await expect(newLuggage).toBeHidden();

  // Nothing chosen yet, Begin Date cleared: the B6 messages.
  await form.getByLabel(/^Begin date/).fill('');
  await form.getByRole('button', { name: 'Send for approval' }).click();
  const alert = page.getByRole('alert').filter({ hasText: 'Complete the placement' });
  await expect(alert.getByRole('listitem')).toContainText([
    'Please select Response Accepted.',
    'Please select Placement Begin Date.',
    'Please explain why this is the Least Restrictive Placement for the child.',
    'Please select Luggage at the time of Placement',
  ]);
  expect(bodies).toEqual([]);
  await expectAccessible(page);

  // No: Reason for Decline and Comments are required, and the placement entry goes.
  await form.getByRole('group', { name: /^Response accepted/ }).getByLabel('No').check();
  await expect(form.getByLabel(/^Reason for decline/)).toBeVisible();
  await expect(form.getByLabel(/^Comments/)).toHaveAccessibleName(/required/);
  await expect(form.getByLabel(/^Begin date/)).toBeHidden();
  await form.getByRole('group', { name: /^Response accepted/ }).getByLabel('Yes').check();

  await form.getByLabel(/^Begin date/).fill('2026-11-04');
  await form.getByLabel(/^Relationship to child/).selectOption('non-relative');
  await form.getByLabel(/least restrictive placement/).fill('SYN: the closest licensed home to school.');
  await form.getByRole('group', { name: /luggage at the time of their placement/ }).getByLabel('No').check();
  await expect(newLuggage).toBeVisible();
  await newLuggage.getByLabel('Yes').check();
  await expectAccessible(page);

  // A server failure, then the server's vacancy refusal word for word, then success.
  await form.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText('Something went wrong! Please retry', { exact: true })).toBeVisible();
  await form.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.locator('ccwis-placement-form').getByText(VACANCY, { exact: true })).toHaveCount(1);
  await form.getByRole('button', { name: 'Send for approval' }).click();
  const done = page.getByRole('dialog', { name: 'Placement added successfully' });
  await expect(done.getByRole('listitem')).toHaveText(PLACEMENT_REMINDERS.map((r) => r.label));
  await expectAccessible(page);
  await done.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('status').getByText('Placement added successfully', { exact: true })).toBeVisible();
  expect(bodies).toHaveLength(3);
  expect(bodies[2]).toMatchObject({
    providerId: BIRCH_DETAILS.providerId,
    location: 'in-state',
    details: {
      responseAccepted: 'yes',
      structure: 'regular-foster-care',
      relationshipToChild: 'non-relative',
      outsideJurisdiction: false,
      luggage: { had: 'no', newPurchased: 'yes' },
    },
  });
  expect((bodies[2] as { details: Record<string, unknown> }).details).not.toHaveProperty('referralSentOn');
});

test('supervisor Placement review: the B6 fields, Approve pre-selected, the comment required', async ({
  page,
}) => {
  const decisions: unknown[] = [];
  await mockApi(page);
  await code(page, 'placement-location', LOCATIONS);
  await page.route('**/api/v1/work/approvals', (route) => route.fulfill({ json: [PLACEMENT_APPROVAL] }));
  await page.route('**/api/v1/approvals/subjects/**', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/casework/placements/*/review', (route) =>
    route.fulfill({ json: PLACEMENT_REVIEW }),
  );
  await page.route('**/api/v1/work/approvals/*/decide', async (route) => {
    decisions.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { ok: true } });
  });
  await page.goto('/app/work/approvals');
  await page.getByRole('button', { name: 'Review Placement · SVC-26-00003' }).click();
  const dialog = page.getByRole('dialog', { name: 'Placement review: Avery Testcase' });
  for (const label of [
    'Type',
    'Provider information',
    'Referral sent date',
    'Description',
    'Start date',
    'Outside jurisdiction',
    'Relationship to child',
    'Placement structure',
    'Response accepted',
    'Reason for decline',
    'Rate category',
    'Program name',
    'Comments',
    'Approval status',
  ])
    await expect(dialog.getByRole('term').filter({ hasText: new RegExp(`^${label}$`) })).toHaveCount(1);
  await expect(dialog.getByRole('definition').filter({ hasText: 'SYN Resource Program' })).toBeVisible();
  await expect(dialog.getByRole('radio', { name: 'Approve' })).toBeChecked();
  await expect(dialog.getByRole('radio', { name: 'Return to worker' })).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Submit' }).click();
  await expect(dialog.getByText('Please enter Supervisor Comment/Reason.')).toBeVisible();
  await expect(dialog.getByLabel(/Supervisor comment\/reason/)).toBeFocused();
  expect(decisions).toEqual([]);
  await expectAccessible(page);
  await dialog.getByLabel(/Supervisor comment\/reason/).fill('SYN: home study checked.');
  await dialog.getByRole('button', { name: 'Submit' }).click();
  await expect(dialog).toBeHidden();
  expect(decisions).toEqual([{ decision: 'approve', note: 'SYN: home study checked.' }]);
  await expect(page.getByText('Approved: Placement · SVC-26-00003')).toBeVisible();

  // Return (in the row's More actions menu since the 2026-11-06 mockups) opens the same review
  // with Return to worker chosen.
  await page.getByRole('button', { name: 'More actions: Placement · SVC-26-00003' }).click();
  await page.getByRole('button', { name: 'Return Placement · SVC-26-00003' }).click();
  await expect(dialog.getByRole('radio', { name: 'Return to worker' })).toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('exit End Date and End Time, no delete, and the Person tab guard', async ({ page }) => {
  await setUp(page);
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  await page
    .getByRole('tablist', { name: 'Removal and placement' })
    .getByRole('tab', { name: 'Placement' })
    .click();
  await page.getByRole('button', { name: /^View Placement/ }).first().click();
  await page.getByText('Exit this placement').first().click();
  const exit = page.getByRole('group', { name: 'Placement exit' });
  await expect(exit.getByLabel(/^End date/)).toBeVisible();
  await expect(exit.getByLabel(/^End time/)).toBeVisible();
  // Increment 266 (GAP4-27): Reason for exit appears once the exit type is chosen.
  await exit.getByLabel(/^Exit type/).selectOption('change-of-placement');
  await expect(exit.getByLabel(/^Reason for exit/)).toBeVisible();
  await expect(page.getByRole('button', { name: /delete/i })).toHaveCount(0);
  await expectAccessible(page);

  // The person profile: Living arrangement points to the Placement tab and offers no Add. One rule
  // since the stack fix (c2033e95): increment 229's livingArrangementCase, not 243's placementTab.
  const records = PERSON_RECORD_MOCKS[`/persons/${PERSON_PROFILE.id}/records`] as Record<string, unknown>;
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/records`, (route) =>
    route.fulfill({ json: { ...records, livingArrangementCase: SERVICE_CASE_IN_CARE.id } }),
  );
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await page.getByRole('tab', { name: 'Living arrangement' }).click();
  await expect(page.getByText(/This child has an Out of Home program/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the Removal and placement tab' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add living arrangement' })).toHaveCount(0);
  await expectAccessible(page);
});
