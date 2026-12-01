import { expect, type Locator, type Page } from '@playwright/test';
import { agencyDay, caseTab, removalTab } from './live-session';

/**
 * Increments 286 and 287: the steps the guardianship and adoption live walks share: drawing a
 * signature on a pad, the supervisor's decision on the step the inbox link opens, the court records
 * (petition, hearing concluded, order), legal custody, placement exits and placements on past days.
 * Synthetic data only.
 */

/** A past day `daysAgo` back (agency calendar) at `time`, as a `datetime-local` value. */
export const pastAt = (daysAgo: number, time = '10:00') => `${agencyDay(daysAgo)}T${time}`;

/** Draws a short zig-zag on a signature pad (a canvas named "… drawing area"). */
export async function drawSignature(page: Page, pad: Locator): Promise<void> {
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  if (!box) throw new Error('The signature pad is not on the screen');
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 20, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + 20 + i * 25, y + (i % 2 ? -15 : 15));
  await page.mouse.up();
}

/** Opens an approval from the queue by its link ("<title> · <case>"), which opens the step itself. */
export async function openFromInbox(page: Page, title: string, caseNumber: string): Promise<void> {
  await page.goto('/app/work/approvals');
  await page.getByRole('searchbox', { name: 'Search Approvals' }).fill(caseNumber);
  await page.getByRole('link', { name: `${title} · ${caseNumber}`, exact: true }).click();
}

/**
 * The supervisor's decision on the step the inbox opened (GAP1-26, GAP2-14…): the "Approval status"
 * box (a group, a form or a region, by step), Approved, a comment where the box asks one, Submit.
 * `review` is the row button that opens the record first (annual reviews).
 */
export async function decideOnStep(
  page: Page,
  title: string,
  caseNumber: string,
  done: RegExp,
  review?: RegExp,
): Promise<void> {
  await openFromInbox(page, title, caseNumber);
  if (review) await page.getByRole('button', { name: review }).first().click();
  const box = page
    .getByRole('form', { name: /^Approval status/ })
    .or(page.getByRole('group', { name: /^Approval status/ }))
    .or(page.getByRole('region', { name: /^Approval status/ }))
    .first();
  await box.getByRole('radio', { name: 'Approved' }).check();
  const note = box.getByRole('textbox');
  if (await note.count()) await note.first().fill('SYN: reviewed and approved.');
  const own = box.getByRole('button', { name: 'Submit', exact: true });
  await ((await own.count()) ? own : page.getByRole('button', { name: 'Submit', exact: true })).click();
  await expect(page.getByRole('status').filter({ hasText: done }).first()).toBeVisible();
}

export interface Hearing {
  readonly child: string;
  readonly petitionType: string;
  readonly hearingType: string;
  /** The hearing (and the petition's filing) day, days ago. */
  readonly daysAgo: number;
  readonly notes: string;
  readonly noFurtherInvolvement?: boolean;
  /** Other clients named on the petition (ADP1-? : the mother on the TPR petition). */
  readonly otherClients?: readonly string[];
  /** "Is there another court hearing scheduled?" Yes with this type, `nextInDays` from today. */
  readonly next?: { readonly type: string; readonly inDays: number };
}

/**
 * GAP3-? / ADP2-?: a petition for the child (type, court, then its Court Petition ID with Edit), the
 * child's court case number, the hearing scheduled under it and updated to Concluded on that day.
 */
export async function concludedHearing(page: Page, caseUrl: string, h: Hearing): Promise<void> {
  await caseTab(page, caseUrl, 'Court');
  const petition = page.getByRole('group', { name: 'Add petition details' });
  await petition
    .getByRole('group', { name: /^Petition for child/ })
    .getByRole('checkbox', { name: h.child })
    .check();
  await petition.getByRole('combobox', { name: /^Type of petition/ }).selectOption(h.petitionType);
  await petition.getByRole('textbox', { name: /^Petition date/ }).fill(agencyDay(h.daysAgo + 2));
  await petition.getByRole('textbox', { name: /^Court \(required\)/ }).fill('SYN Juvenile Court');
  for (const other of h.otherClients ?? [])
    await petition
      .getByRole('group', { name: 'Other clients named on the petition' })
      .getByRole('checkbox', { name: other })
      .check();
  await petition.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Petition details saved successfully').first()).toBeVisible();
  const petitionId = `SYN-JV-${Date.now() % 1_000_000}`;
  await page
    .getByRole('button', { name: new RegExp(`^Edit the .* petition of ${h.child}$`) })
    .first()
    .click();
  const edit = page.getByRole('group', { name: 'Edit petition details' });
  await edit.getByRole('textbox', { name: 'Court petition ID' }).fill(petitionId);
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Petition details saved successfully').first()).toBeVisible();
  await page.getByRole('button', { name: /^Court case numbers/ }).click();
  const numbers = page.getByRole('dialog', { name: 'Court case numbers' });
  const caseNo = numbers.getByLabel(/^Court case number/);
  await numbers.getByLabel(/^Client/).selectOption({ label: h.child });
  await caseNo.fill(`SYN-CC-${Date.now() % 1_000_000}`);
  await numbers.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Court case number saved successfully').first()).toBeVisible();
  await numbers.getByRole('button', { name: 'Close' }).click();
  const schedule = page.getByRole('group', { name: 'Schedule hearing' });
  const pick = schedule.getByRole('combobox', { name: /^Court petition/ });
  const option = pick.locator('option').filter({ hasText: petitionId });
  await pick.selectOption((await option.getAttribute('value')) ?? '');
  await schedule.getByRole('combobox', { name: 'Court case number' }).selectOption({ index: 1 });
  await schedule.getByRole('combobox', { name: /^Scheduled hearing type/ }).selectOption(h.hearingType);
  await schedule.getByRole('textbox', { name: /^Hearing date/ }).fill(agencyDay(h.daysAgo));
  await schedule.getByRole('textbox', { name: /^Hearing time/ }).fill('09:30');
  await schedule.getByRole('button', { name: 'Add hearing' }).click();
  await expect(page.getByText('Hearing details saved successfully').first()).toBeVisible();
  await page
    .getByRole('region', { name: 'Hearings' })
    .getByRole('row')
    .filter({ hasText: petitionId })
    .filter({ hasText: 'Scheduled' })
    .getByRole('button', { name: /^Update the / })
    .first()
    .click();
  const update = page.getByRole('group', { name: /^Update the .* hearing$/ });
  await update.getByRole('textbox', { name: 'Hearing notes' }).fill(h.notes);
  await update.getByRole('combobox', { name: /^Hearing status/ }).selectOption('held');
  await update.getByRole('textbox', { name: /^Held on/ }).fill(pastAt(h.daysAgo, '09:30'));
  if (h.noFurtherInvolvement)
    await update
      .getByRole('group', { name: 'No further involvement with court' })
      .getByRole('checkbox', { name: h.child })
      .check();
  const another = update.getByRole('group', { name: 'Is there another court hearing scheduled?' });
  if (h.next) {
    await another.getByRole('radio', { name: 'Yes' }).check();
    await update.getByRole('textbox', { name: /^Next hearing date/ }).fill(agencyDay(-h.next.inDays));
    await update.getByRole('combobox', { name: /^Next hearing type/ }).selectOption(h.next.type);
  } else await another.getByRole('radio', { name: 'No' }).check();
  await update.getByRole('button', { name: 'Update', exact: true }).click();
  await expect(page.getByText('Hearing details saved successfully').first()).toBeVisible();
}

export interface Order {
  readonly hearingType: string;
  readonly outcome: string;
  readonly daysAgo: number;
  readonly plan: string;
  readonly details: string;
}

/** The court order on the concluded hearing: outcome, date, efforts to finalise, plan, received. */
export async function recordOrder(page: Page, caseUrl: string, o: Order): Promise<void> {
  await caseTab(page, caseUrl, 'Court');
  await page
    .getByRole('button', { name: new RegExp(`^Record the order of the ${o.hearingType} hearing`) })
    .first()
    .click();
  const order = page.getByRole('group', { name: new RegExp(`^Order of the ${o.hearingType} hearing`) });
  await order.getByRole('checkbox', { name: o.outcome, exact: true }).check();
  await order.getByRole('textbox', { name: /^Court order date/ }).fill(agencyDay(o.daysAgo));
  await order
    .getByRole('checkbox', { name: "Reasonable efforts were made to finalize the child's permanency plan" })
    .check();
  await order.getByRole('combobox', { name: 'Permanency plan' }).selectOption({ label: o.plan });
  await order.getByRole('checkbox', { name: 'Court Order Received By the Local Agency' }).check();
  await order.getByRole('textbox', { name: /^Court order details/ }).fill(o.details);
  await order.getByRole('button', { name: 'Save the order' }).click();
  await page
    .getByRole('alertdialog', { name: /^Save this court order\?/ })
    .getByRole('button', { name: 'Yes' })
    .click();
  await expect(page.getByText('Court order recorded.').first()).toBeVisible();
}

/** Legal custody: the child's current record ends on `endDaysAgo`. */
export async function endCustody(page: Page, child: string, current: string, endDaysAgo: number) {
  await page.getByRole('combobox', { name: 'Child', exact: true }).selectOption({ label: child });
  await page
    .getByRole('table', { name: 'Legal custody' })
    .getByRole('row')
    .filter({ hasText: current })
    .filter({ hasText: 'Current' })
    .getByRole('button', { name: /^Edit legal custody/ })
    .click();
  const edit = page.getByRole('group', { name: /^Edit legal custody of/ });
  await edit.getByLabel(/^End date/).fill(agencyDay(endDaysAgo));
  await edit.getByRole('button', { name: 'Update', exact: true }).click();
  await expect(page.getByText('Court - Legal custody saved successfully').first()).toBeVisible();
}

/** Legal custody: a new record from `fromDaysAgo` (a named custodian where the value needs one). */
export async function addCustody(
  page: Page,
  child: string,
  value: string,
  label: string,
  fromDaysAgo: number,
  custodian?: { name: string; relationship: string },
) {
  await page.getByRole('combobox', { name: 'Child', exact: true }).selectOption({ label: child });
  await page.getByRole('button', { name: 'Add legal custody' }).click();
  const add = page.getByRole('group', { name: /^Add legal custody of/ });
  await add.getByLabel(/^Legal custody/).selectOption(value);
  await add.getByLabel(/^Begin date/).fill(agencyDay(fromDaysAgo));
  if (custodian) {
    await add.getByRole('textbox', { name: 'Custodian name' }).fill(custodian.name);
    await add.getByRole('textbox', { name: 'Relationship' }).fill(custodian.relationship);
  }
  await add.getByRole('button', { name: 'Add information' }).click();
  await expect(page.getByText('Court - Legal custody saved successfully').first()).toBeVisible();
  await expect(
    page.getByRole('table', { name: 'Legal custody' }).getByRole('row').filter({ hasText: label }).first(),
  ).toContainText('Current');
}

export interface ExitSteps {
  readonly provider: string;
  readonly daysAgo: number;
  readonly reason: string;
}

/**
 * GAP3-? / ADP4-?: the placement's Exit: end date and time, "Permanently Leaving Custody & Care"
 * with the reason, luggage; the confirmation that the removal and the out-of-home program assignment
 * end once approved; then the Court prompt's "Go to Court › Legal Custody".
 */
export async function permanentExit(page: Page, caseUrl: string, s: ExitSteps): Promise<void> {
  await removalTab(page, caseUrl, 'Placement');
  await page
    .getByRole('button', { name: new RegExp(`^View Placement.*with ${s.provider},`) })
    .first()
    .click();
  await page.getByText('Exit this placement').first().click();
  const exit = page.getByRole('group', { name: 'Placement exit' });
  await exit.getByLabel(/^End date/).fill(agencyDay(s.daysAgo));
  await exit.getByLabel(/^End time/).fill('12:00');
  await exit.getByLabel(/^Exit type/).selectOption('permanently-leaving');
  await exit.getByLabel(/^Reason for exit/).selectOption(s.reason);
  await exit
    .getByRole('group', { name: /luggage before their removal was exited/ })
    .getByLabel('Yes')
    .check();
  await exit.getByRole('button', { name: 'Send the exit for approval' }).click();
  const confirm = page.getByRole('dialog', { name: 'Permanently leaving custody and care' });
  await expect(confirm).toContainText(
    'removal and out-of-home program assignment will end on the exit date once the supervisor approves',
  );
  await confirm.getByRole('button', { name: 'Yes, send the exit' }).click();
  const court = page.getByRole('dialog', { name: 'Update the legal information' });
  await expect(court).toContainText('Please update all legal information in the Court tab.');
  await court.getByRole('button', { name: 'Go to Court › Legal Custody' }).click();
  await expect(page.getByRole('heading', { name: 'Legal Custody', exact: true })).toBeFocused();
}

export interface NewPlacement {
  readonly child: string;
  readonly provider: string;
  readonly providerId: string;
  readonly structure: string;
  readonly relationship: string;
  readonly daysAgo: number;
}

/**
 * A placement through Search Provider (public, by provider ID) on a past day; returns the alert the
 * form shows when the API refuses it (or an empty locator when it is sent).
 */
export async function sendPlacement(page: Page, caseUrl: string, s: NewPlacement): Promise<Locator> {
  await removalTab(page, caseUrl, 'Placement');
  const cards = page.getByRole('group', { name: 'Children on this case: tick the children, then Add' });
  await cards.getByRole('checkbox', { name: s.child, exact: true }).check();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: /^Add for / });
  await chooser.getByRole('radio', { name: 'Create a Placement for the child/children' }).check();
  await chooser.getByRole('button', { name: 'Continue' }).click();
  const panel = page.getByRole('region', { name: 'New placement' });
  const search = panel.getByRole('group', { name: 'Search provider' });
  await search.getByLabel('Public', { exact: true }).check();
  await search.getByLabel('Provider ID').fill(s.providerId);
  await search.getByRole('button', { name: 'Search' }).click();
  await panel.getByRole('radio', { name: `Select ${s.provider}`, exact: true }).check();
  await panel.getByRole('button', { name: /^Next/ }).click();
  const form = panel.getByRole('group', { name: /^Create a placement for / });
  await form
    .getByRole('group', { name: /^Response accepted/ })
    .getByLabel('Yes', { exact: true })
    .check();
  await form.getByLabel(/^Placement structure/).selectOption(s.structure);
  await form.getByLabel(/^Begin date/).fill(agencyDay(s.daysAgo));
  await form.getByLabel(/^Begin time/).fill('10:00');
  await form.getByLabel('Relationship to child').selectOption(s.relationship);
  await form
    .getByLabel(/least restrictive placement/)
    .fill('SYN: a licensed home that meets the child’s needs.');
  await form
    .getByRole('group', { name: /^Did the child have luggage at the time of their placement/ })
    .getByLabel('No', { exact: true })
    .check();
  await form
    .getByRole('group', { name: 'Was new luggage provided at the time of their placement?' })
    .getByLabel('Yes', { exact: true })
    .check();
  await form.getByRole('button', { name: 'Send for approval' }).click();
  const added = page.getByRole('dialog', { name: 'Placement added successfully' });
  const refused = page.getByRole('alert').filter({ hasText: /overlapping|cannot|not allowed/ });
  await expect(added.or(refused).first()).toBeVisible();
  if (await added.isVisible()) {
    await added.getByRole('button', { name: 'OK' }).click();
    return page.getByRole('alert').filter({ hasText: /^$^/ });
  }
  return refused.first();
}

/**
 * ADP3-43…3-45: the hearing a concluded hearing scheduled ("Is there another court hearing
 * scheduled?" Yes) is updated to Concluded, with no further involvement with the court.
 */
export async function concludeScheduledHearing(
  page: Page,
  caseUrl: string,
  h: { child: string; type: string; daysAgo: number; notes: string },
): Promise<void> {
  await caseTab(page, caseUrl, 'Court');
  await page
    .getByRole('table', { name: 'Hearings', exact: true })
    .getByRole('row')
    .filter({ hasText: h.type })
    .filter({ hasText: 'Scheduled' })
    .getByRole('button', { name: /^Update the / })
    .first()
    .click();
  const update = page.getByRole('group', { name: /^Update the .* hearing$/ });
  await update.getByRole('textbox', { name: 'Hearing notes' }).fill(h.notes);
  await update.getByRole('combobox', { name: /^Hearing status/ }).selectOption('held');
  await update.getByRole('textbox', { name: /^Held on/ }).fill(pastAt(h.daysAgo, '09:30'));
  await update
    .getByRole('group', { name: 'No further involvement with court' })
    .getByRole('checkbox', { name: h.child })
    .check();
  await update
    .getByRole('group', { name: 'Is there another court hearing scheduled?' })
    .getByRole('radio', { name: 'No' })
    .check();
  await update.getByRole('button', { name: 'Update', exact: true }).click();
  await expect(page.getByText('Hearing details saved successfully').first()).toBeVisible();
}
