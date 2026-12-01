import { expect, type Page, test } from '@playwright/test';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { OOH_228_CASE } from './fixtures-ooh-228';
import { EXIT_OPTIONS_WITH_AGREEMENT } from './fixtures-exit-266';
import { PERSONS } from './fixtures-cps-ir';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 266 (GAP2-31, GAP4-26, GAP4-27; ADP4-11 to ADP4-13): the placement Exit form. Reason for
 * exit appears after the exit type with that type's reasons; the required fields and the luggage
 * message; no future exit date and none after the subsidy agreement start; a permanent exit is
 * confirmed (the removal and the out-of-home program assignment end once the supervisor approves),
 * then the prompt to update the legal information opens Court › Legal Custody on the child. Zero
 * WCAG 2.2 AA violations, dialogs included. Synthetic data only.
 */
test.describe.configure({ timeout: 90_000 });

async function setUp(page: Page): Promise<unknown[]> {
  const bodies: unknown[] = [];
  await mockApi(page);
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}`, (route) =>
    route.fulfill({ json: OOH_228_CASE }),
  );
  await page.route('**/api/v1/approvals/subjects/**', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/casework/placements/*/transitions/request-exit', (route) => {
    bodies.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { id: 'pl2' } });
  });
  return bodies;
}

async function openExit(page: Page) {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  await page
    .getByRole('tablist', { name: 'Removal and placement' })
    .getByRole('tab', { name: 'Placement' })
    .click();
  await page
    .getByRole('button', { name: /^View Placement/ })
    .first()
    .click();
  await page.getByText('Exit this placement').first().click();
  return page.getByRole('group', { name: 'Placement exit' });
}

test('required fields, reasons by exit type, confirm and the Court prompt', async ({ page }) => {
  const bodies = await setUp(page);
  const exit = await openExit(page);
  // The explanation is pre-filled from the placement; Reason for exit waits for the exit type.
  await expect(exit.getByLabel(/^Explain why this is the least restrictive/)).not.toHaveValue('');
  await expect(exit.getByLabel(/^Reason for exit/)).toHaveCount(0);
  const type = exit.getByLabel(/^Exit type/);
  await expect(type.getByRole('option')).toHaveText([
    'Choose…',
    'Change of Placement',
    'Change of placement structure only',
    'Permanently Leaving Custody & Care',
  ]);
  // No future exit date (the calendar's latest day is today).
  const max = await exit.getByLabel(/^End date/).getAttribute('max');
  expect(max).toMatch(/^\d{4}-\d{2}-\d{2}$/);

  // Send with nothing chosen: the required messages, luggage included; nothing is sent.
  await exit.getByRole('button', { name: 'Send the exit for approval' }).click();
  await expect(exit.getByText('Please select the exit type.')).toBeVisible();
  await expect(
    exit.getByText('Please select if the child had luggage before their removal was exited.'),
  ).toBeVisible();
  expect(bodies).toHaveLength(0);
  await expectAccessible(page);

  // Permanently leaving offers the reasons that end care only.
  await type.selectOption('permanently-leaving');
  const reason = exit.getByLabel(/^Reason for exit/);
  await expect(reason.getByRole('option')).toHaveText([
    'Choose…',
    'Guardianship – relative',
    'Adoption – non-relative',
    'Reunify with parent or legal guardian',
  ]);
  await reason.selectOption('custody-guardianship-relative');
  const luggage = exit.getByRole('group', { name: /luggage before their removal was exited/ });
  await luggage.getByLabel('Yes').check();
  await expect(exit.getByText('Please select if the child had luggage')).toHaveCount(0);

  // The confirmation: removal and out-of-home program assignment end once the supervisor approves.
  await exit.getByRole('button', { name: 'Send the exit for approval' }).click();
  const confirm = page.getByRole('dialog', { name: 'Permanently leaving custody and care' });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('“Permanently Leaving Custody & Care” is selected.');
  await expect(confirm).toContainText(
    'removal and out-of-home program assignment will end on the exit date once the supervisor approves',
  );
  await expectAccessible(page);
  // Cancel (No) sends nothing.
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  expect(bodies).toHaveLength(0);
  await exit.getByRole('button', { name: 'Send the exit for approval' }).click();
  await confirm.getByRole('button', { name: 'Yes, send the exit' }).click();

  // Sent with the luggage answer and the explanation; then the Court prompt.
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0]).toMatchObject({
    exitType: 'permanently-leaving',
    exitReason: 'custody-guardianship-relative',
    luggage: { had: 'yes' },
    justification: expect.stringContaining('SYN'),
  });
  const court = page.getByRole('dialog', { name: 'Update the legal information' });
  await expect(court).toBeVisible();
  await expect(court).toContainText('Please update all legal information in the Court tab.');
  await expectAccessible(page);
  await court.getByRole('button', { name: 'Go to Court › Legal Custody' }).click();
  await expect(page.getByRole('heading', { name: 'Legal Custody', exact: true })).toBeFocused();
  await expect(page.locator('#lc-for')).toHaveValue(PERSONS.child.id);
  await expectAccessible(page);
});

test('a change of placement is sent without the confirmation; the agreement start bounds the date', async ({
  page,
}) => {
  const bodies = await setUp(page);
  await page.route('**/api/v1/casework/placements/*/exit-options', (route) =>
    route.fulfill({ json: EXIT_OPTIONS_WITH_AGREEMENT }),
  );
  const exit = await openExit(page);
  // Increment 282's wording: the exit date should be the agreement start; it cannot be later.
  await expect(
    exit.getByText(/The subsidy agreement starts .*\. The exit date should be that day .*; it cannot be later\./),
  ).toBeVisible();
  await expect(exit.getByLabel(/^End date/)).toHaveAttribute(
    'max',
    EXIT_OPTIONS_WITH_AGREEMENT.agreementStartOn!,
  );
  // A date after the agreement start is refused on the screen (no overlap, ADP4-11).
  await exit.getByLabel(/^End date/).fill(EXIT_OPTIONS_WITH_AGREEMENT.today);
  await exit.getByLabel(/^Exit type/).selectOption('change-of-placement');
  await expect(exit.getByLabel(/^Reason for exit/).getByRole('option')).toHaveText([
    'Choose…',
    "Move to meet the child's needs",
  ]);
  await exit.getByLabel(/^Reason for exit/).selectOption('child-needs');
  await exit
    .getByRole('group', { name: /luggage before their removal was exited/ })
    .getByLabel('No')
    .check();
  await exit.getByRole('button', { name: 'Send the exit for approval' }).click();
  await expect(exit.getByText(/cannot be after the subsidy agreement start/)).toBeVisible();
  expect(bodies).toHaveLength(0);
  await expectAccessible(page);

  await exit.getByLabel(/^End date/).fill(EXIT_OPTIONS_WITH_AGREEMENT.agreementStartOn!);
  await exit.getByRole('button', { name: 'Send the exit for approval' }).click();
  await expect.poll(() => bodies.length).toBe(1);
  await expect(page.getByRole('dialog', { name: 'Permanently leaving custody and care' })).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Update the legal information' })).toBeHidden();
  expect(bodies[0]).toMatchObject({ exitType: 'change-of-placement', luggage: { had: 'no' } });
});
