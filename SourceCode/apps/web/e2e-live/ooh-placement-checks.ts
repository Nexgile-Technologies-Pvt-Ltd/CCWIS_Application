import { expect, type Locator, type Page } from '@playwright/test';
import { removalTab, shot } from './live-session';

/**
 * Demo validation of the "Out of Home Services" videos, first half (spec part A OOH-26 to OOH-31,
 * spec part B, B6): the Placement tab checks the straight walk does not make. The chooser, the
 * placement categories, Search Provider and its results grid, the Add Provider form and its
 * conditional questions, a start before the removal refused (OOH-17), the next-steps dialog, the
 * supervisor's Return to worker and the worker's edit and re-send (OOH-31), the worker's actions on
 * an approved placement (Edit, Void, Exit; no delete), and a second placement refused while one is
 * current (OOH-26). Synthetic data only.
 */

export interface PlaceSteps {
  readonly children: readonly string[];
  readonly provider: string;
  readonly providerId: string;
  readonly structure: string;
  /** datetime-local of the placement entry (on or after the removal). */
  readonly startAt: string;
  /** datetime-local before the removal: refused with "A placement cannot start before the removal." */
  readonly beforeRemovalAt: string;
  readonly justification: string;
  readonly shot?: string;
}

const SEARCH_FIELDS = [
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
];
const RESULT_COLUMNS = [
  'Select',
  'Provider ID',
  'Provider name',
  'Program name',
  'Preferred',
  'Vacancy',
  'Placement structure',
  'Provider category',
  'Action',
];
export const NEXT_STEPS = [
  'Court order upload',
  'Family involvement meeting notes',
  'Health history updates for the child/children',
  'Physical safety checks and reports upload',
  'Best interest determination assessment',
  'Transportation plan',
];

/** Ticks the children, Add, "Create a Placement", Continue: the New placement panel. */
async function openPlacement(page: Page, caseUrl: string, children: readonly string[]): Promise<Locator> {
  await removalTab(page, caseUrl, 'Placement');
  const cards = page.getByRole('group', { name: 'Children on this case: tick the children, then Add' });
  for (const child of children) await cards.getByRole('checkbox', { name: child, exact: true }).check();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: /^Add for / });
  await expect(
    chooser.getByRole('radio', { name: 'Create a Living Arrangement for the child/children' }),
  ).toBeVisible();
  await chooser.getByRole('radio', { name: 'Create a Placement for the child/children' }).check();
  await chooser.getByRole('button', { name: 'Continue' }).click();
  return page.getByRole('region', { name: 'New placement' });
}

/** Search Provider (Public, by Provider ID), Select the provider, Next: the Add Provider form. */
async function searchAndPick(
  panel: Locator,
  s: Pick<PlaceSteps, 'provider' | 'providerId'>,
  checkResults = false,
): Promise<Locator> {
  const search = panel.getByRole('group', { name: 'Search provider' });
  await search.getByLabel('Public', { exact: true }).check();
  await search.getByLabel('Provider ID').fill(s.providerId);
  await search.getByRole('button', { name: 'Search' }).click();
  if (checkResults) {
    // B6 results grid: its columns, View map (Q-A10: disabled) and Back to search.
    const results = panel.getByRole('table', { name: 'Search results' });
    for (const column of RESULT_COLUMNS)
      await expect(results.getByRole('columnheader', { name: column, exact: true })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'View map' })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Back to search' })).toBeVisible();
  }
  await panel.getByRole('radio', { name: `Select ${s.provider}`, exact: true }).check();
  await panel.getByRole('button', { name: /^Next/ }).click();
  return panel.getByRole('group', { name: /^Create a placement for / });
}

/** Fills the Add Provider form (Response Yes, the structure, the entry, the explanation, luggage No/Yes). */
async function fillProvider(form: Locator, s: Pick<PlaceSteps, 'structure' | 'startAt' | 'justification'>) {
  await form
    .getByRole('group', { name: /^Response accepted/ })
    .getByLabel('Yes', { exact: true })
    .check();
  const structure = form.getByLabel(/^Placement structure/);
  if (!(await structure.inputValue())) await structure.selectOption(s.structure);
  await form.getByLabel(/^Begin date/).fill(s.startAt.slice(0, 10));
  await form.getByLabel(/^Begin time/).fill(s.startAt.slice(11, 16));
  await form.getByLabel('Relationship to child').selectOption('non-relative');
  await form.getByLabel(/least restrictive placement/).fill(s.justification);
  await form
    .getByRole('group', { name: /^Did the child have luggage at the time of their placement/ })
    .getByLabel('No', { exact: true })
    .check();
  await form
    .getByRole('group', { name: 'Was new luggage provided at the time of their placement?' })
    .getByLabel('Yes', { exact: true })
    .check();
}

/**
 * OOH-26 to OOH-30 and B6 "Search", "Add provider form", "Messages" and "Success dialog": the whole
 * placement entry with its labels checked, a start before the removal refused first, then sent.
 */
export async function placeWithChecks(page: Page, caseUrl: string, s: PlaceSteps): Promise<void> {
  const panel = await openPlacement(page, caseUrl, s.children);
  // OOH-27: the information panel of placement categories.
  const info = panel.getByRole('complementary', { name: 'Placement categories' });
  for (const line of [
    'Kinship care',
    'Regular or traditional foster care',
    'Treatment foster care',
    'Group home',
  ])
    await expect(info).toContainText(line);
  await expect(info).toContainText('least restrictive');
  // OOH-28, B6 Search: the fields, the Public/Private hint, Clear and Search.
  const search = panel.getByRole('group', { name: 'Search provider' });
  await expect(search.getByText(/Public: kinship homes and agency resource homes\. Private:/)).toBeVisible();
  await search.getByLabel('Private', { exact: true }).check();
  await expect(search.getByLabel('Provider name')).toBeVisible();
  await search.getByLabel('Public', { exact: true }).check();
  for (const label of ['First name', 'Middle name', 'Last name', ...SEARCH_FIELDS])
    await expect(search.getByLabel(label, { exact: true })).toBeVisible();
  await expect(search.getByRole('button', { name: 'Clear' })).toBeVisible();
  const form = await searchAndPick(panel, s, true);

  // OOH-29, B6 Add provider: PLACEMENT DETAILS read-only, the automatic referral date, RESPONSE.
  const details = form.getByRole('region', { name: 'Placement details' });
  await expect(details).toContainText(s.provider);
  for (const term of ['Provider ID', 'Provider organization name', 'Address', 'Description', 'Phone number'])
    await expect(details.getByRole('term').filter({ hasText: term })).toBeVisible();
  await expect(details.getByText('Primary worker / licensing co-ordinator')).toBeVisible();
  await expect(
    form.getByLabel('Child has been placed with a provider outside his/her jurisdiction'),
  ).toBeVisible();
  await expect(form.getByText(/^Referral sent date/)).toBeVisible();
  await expect(form.getByText('(automatic: the day the referral is sent)')).toBeVisible();
  const response = form.getByRole('group', { name: /^Response accepted/ });
  await response.getByLabel('No', { exact: true }).check();
  await expect(form.getByLabel(/^Reason for decline/)).toBeVisible();
  await expect(form.getByText(/^Comments\s*\(required\)/)).toBeVisible();
  await expect(form.getByLabel(/^Begin date/)).toBeHidden();
  await response.getByLabel('Yes', { exact: true }).check();
  await expect(form.getByLabel(/^Reason for decline/)).toBeHidden();
  await expect(form.getByLabel(/^Placement structure/)).not.toHaveValue('');
  await expect(form.getByText('Rate category:')).toBeVisible();
  await expect(form.getByText('(automatic, from the placement structure)')).toBeVisible();
  const relationship = (
    await form.getByLabel('Relationship to child').locator('option').allTextContents()
  ).map((t) => t.trim());
  expect(relationship).toEqual(expect.arrayContaining(['Relative', 'Non-Relative']));
  // B6 messages: the required answers on SEND with the entry empty (the begin date starts as today).
  await form.getByLabel(/^Begin date/).fill('');
  await form.getByRole('button', { name: 'Send for approval' }).click();
  const missing = page.getByRole('alert').filter({ hasText: 'Complete the placement' });
  await expect(missing).toContainText('Please select Placement Begin Date.');
  await expect(missing).toContainText('Please select Luggage at the time of Placement');
  // LUGGAGE: the follow-up only after No.
  const luggage = form.getByRole('group', {
    name: /^Did the child have luggage at the time of their placement/,
  });
  const followUp = form.getByRole('group', {
    name: 'Was new luggage provided at the time of their placement?',
  });
  await luggage.getByLabel('Yes', { exact: true }).check();
  await expect(followUp).toBeHidden();
  // OOH-17: a placement cannot start before the removal date and time.
  await fillProvider(form, { ...s, startAt: s.beforeRemovalAt });
  await form.getByRole('button', { name: 'Send for approval' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'A placement cannot start before the removal.' }),
  ).toBeVisible();
  await form.getByLabel(/^Begin date/).fill(s.startAt.slice(0, 10));
  await form.getByLabel(/^Begin time/).fill(s.startAt.slice(11, 16));
  await expect(form.getByRole('button', { name: 'Back to search results' })).toBeVisible();
  await form.getByRole('button', { name: 'Send for approval' }).click();
  const added = page.getByRole('dialog', { name: 'Placement added successfully' });
  await expect(added.getByText(/Sent to the supervisor for approval/)).toBeVisible();
  for (const step of NEXT_STEPS) await expect(added.getByText(step, { exact: true })).toBeVisible();
  if (s.shot) await shot(page, s.shot);
  await added.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByText('Placement added successfully').first()).toBeVisible();
  const cards = page.getByRole('group', { name: 'Children on this case: tick the children, then Add' });
  for (const child of s.children)
    await expect(cards.getByRole('listitem').filter({ hasText: child })).toContainText(
      /Placement status\s*Review/,
    );
}

/**
 * OOH-31 (B6 "Supervisor review"): the first placement in the queue is returned to the worker, with
 * the review fields and the required comment; the child's name is returned.
 */
export async function returnOnePlacement(sup: Page, caseNumber: string): Promise<string> {
  await sup.goto('/app/work/approvals');
  await sup.getByRole('searchbox', { name: 'Search Approvals' }).fill(caseNumber);
  const button = sup.getByRole('button', { name: new RegExp(`^Review Placement · ${caseNumber}$`) });
  await expect(button.first()).toBeVisible();
  const before = await button.count();
  await button.first().click();
  const dialog = sup.getByRole('dialog', { name: /^Placement review/ });
  const heading = dialog.getByRole('heading', { level: 2 });
  await expect(heading).toHaveText(/^Placement review: .+/);
  const child = /^Placement review: (.+)$/.exec((await heading.textContent())?.trim() ?? '')?.[1] ?? '';
  for (const field of [
    'Type',
    'Provider information',
    'Referral sent date',
    'Start date',
    'Outside jurisdiction',
    'Relationship to child',
    'Placement structure',
    'Response accepted',
    'Rate category',
    'Approval status',
  ])
    await expect(dialog.getByRole('term').filter({ hasText: new RegExp(`^${field}$`, 'i') })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /delete/i })).toHaveCount(0);
  await dialog.getByRole('radio', { name: 'Return to worker' }).check();
  await dialog
    .getByLabel(/^Supervisor comment\/reason/)
    .fill('SYN: confirm the begin time with the provider.');
  await dialog.getByRole('button', { name: 'Submit' }).click();
  await expect(dialog).toBeHidden();
  await expect(button).toHaveCount(before - 1);
  return child;
}

/** OOH-31 (B6): a returned placement is edited (never deleted) and sent again. */
export async function resendReturnedPlacement(page: Page, caseUrl: string, child: string): Promise<void> {
  await removalTab(page, caseUrl, 'Placement');
  const grid = page.getByRole('table', { name: `Placements and living arrangements of ${child}` });
  const row = grid.getByRole('row').filter({ hasText: 'Returned for changes' });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: /^View Placement/ }).click();
  const panel = page.getByRole('region', { name: /^Details: Placement/ });
  await expect(panel.getByText('SYN: confirm the begin time with the provider.')).toBeVisible();
  await expect(panel).toContainText('It cannot be deleted.');
  await expect(panel.getByRole('button', { name: /delete/i })).toHaveCount(0);
  await panel.getByText('Edit this placement', { exact: true }).click();
  await panel
    .getByLabel(/least restrictive placement/)
    .fill('SYN: a licensed home in the school area; the begin time is confirmed with the provider.');
  await panel.getByRole('button', { name: 'Save the correction' }).click();
  await expect(page.getByText('Placement corrected. Send it again when ready.').first()).toBeVisible();
  await removalTab(page, caseUrl, 'Placement');
  await grid
    .getByRole('row')
    .filter({ hasText: 'Returned for changes' })
    .getByRole('button', { name: /^View Placement/ })
    .click();
  await page.getByRole('button', { name: 'Send the corrected placement again' }).click();
  await expect(page.getByText('Placement sent again for approval.').first()).toBeVisible();
  await expect(grid.getByRole('row').filter({ hasText: 'Returned for changes' })).toHaveCount(0);
}

/**
 * OOH-31 (B6): on an approved placement the worker has Edit, Void and Exit, and no delete; the exit
 * asks End Date, End Time, the exit type and reason. B6 grid: TYPE / NAME / ADDRESS / START DATE / END
 * DATE / STATUS / ACTION. Also the card's "Approved · <provider>" placement status.
 */
export async function expectApprovedPlacementActions(
  page: Page,
  caseUrl: string,
  child: string,
  provider: string,
): Promise<void> {
  await removalTab(page, caseUrl, 'Placement');
  const cards = page.getByRole('group', { name: 'Children on this case: tick the children, then Add' });
  await expect(cards.getByRole('listitem').filter({ hasText: child })).toContainText(
    `Approved · ${provider}`,
  );
  const grid = page.getByRole('table', { name: `Placements and living arrangements of ${child}` });
  for (const column of ['Type', 'Name', 'Address', 'Start date', 'End date', 'Status', 'Action'])
    await expect(grid.getByRole('columnheader', { name: column, exact: true })).toBeVisible();
  const row = grid.getByRole('row').filter({ hasText: provider }).filter({ hasText: 'Approved' });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: /^View Placement/ }).click();
  const panel = page.getByRole('region', { name: /^Details: Placement/ });
  for (const action of ['Exit this placement', 'Edit this placement', 'Void this placement'])
    await expect(panel.getByText(action, { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: /delete/i })).toHaveCount(0);
  await panel.getByText('Exit this placement', { exact: true }).click();
  // Increment 266 (GAP4-27): Reason for exit appears once the exit type is chosen.
  await panel.getByLabel(/^Exit type/).selectOption('change-of-placement');
  for (const label of [/^End date/, /^End time/, /^Exit type/, /^Reason for exit/])
    await expect(panel.getByLabel(label)).toBeVisible();
}

/** OOH-26: only one placement at a time; a second one for the child is refused on send. */
export async function expectSecondPlacementRefused(
  page: Page,
  caseUrl: string,
  s: PlaceSteps,
): Promise<void> {
  const panel = await openPlacement(page, caseUrl, s.children);
  const form = await searchAndPick(panel, s);
  await fillProvider(form, s);
  await form.getByRole('button', { name: 'Send for approval' }).click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'The child has a current placement. Exit the current placement first.' }),
  ).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Placement added successfully' })).toBeHidden();
  await page.getByRole('button', { name: 'Cancel the new placement' }).click();
}
