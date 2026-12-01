import { expect, type Page } from '@playwright/test';
import { agencyDay, caseTab, localInput, removalTab, shot } from './live-session';
import { pickWorker } from './pick';

/**
 * Increment 232: the out-of-home steps both live walks take, on the screens of increments 225–250
 * (Case Connect, the assign inbox, Court B2, the B4 removal form and its checklist, the B6 placement
 * search and Add Provider, the program assignments after a removal). Synthetic data only.
 */

/** The removal start checklist's "Primary citizenship required" (B4): Person profile › Is a US citizen? Yes. */
export async function recordCitizenship(page: Page, caseUrl: string, person: string): Promise<void> {
  await page.goto(caseUrl);
  await page.getByRole('link', { name: person }).first().click();
  await page.waitForURL(/app\/persons\//);
  await page.getByRole('button', { name: 'Change the profile' }).click();
  await page
    .getByRole('group', { name: /^Is a US citizen\?/ })
    .getByLabel('Yes', { exact: true })
    .check();
  await expect(page.locator('#pp-cit')).toHaveValue('usa');
  await page.getByRole('button', { name: 'Save the profile' }).click();
  await expect(page.getByText('Person record saved.')).toBeVisible();
}

export interface CourtSteps {
  readonly children: readonly string[];
  /** Petition type key; the form's default is the agency's first, Shelter (increment 241). */
  readonly petitionType?: string;
  readonly hearingHoursAgo: number;
  /** OOH-13: another hearing (adjudication) is scheduled after the shelter care hearing. */
  readonly nextHearingInDays?: number;
  /** The legal custody begin date (OOH-14). */
  readonly custodyFrom: string;
}

/**
 * Increment 241 (B2, OOH-11 to OOH-14): Petition Details (Shelter by default, the Court Petition ID
 * entered with Edit), the court case number, the shelter care hearing scheduled and concluded, and
 * legal custody "Shelter care order to agency" for each child. The removal checklist needs it.
 */
export async function recordCourtBeforeRemoval(page: Page, caseUrl: string, s: CourtSteps): Promise<void> {
  await caseTab(page, caseUrl, 'Court');
  await expect(page.getByText(/Removed children must have court oversight/).first()).toBeVisible();
  const petition = page.getByRole('group', { name: 'Add petition details' });
  const forChild = petition.getByRole('group', { name: /Petition for child/ });
  for (const child of s.children) await forChild.getByRole('checkbox', { name: child }).check();
  await petition.getByLabel(/^Court \(required\)/).fill('SYN Juvenile Court');
  if (s.petitionType) await petition.getByLabel(/^Type of petition/).selectOption(s.petitionType);
  else await expect(petition.getByLabel(/^Type of petition/)).toHaveValue('shelter');
  await petition.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Petition details saved successfully')).toBeVisible();
  for (const child of s.children) await courtForChild(page, child, s);
  for (const child of s.children) await addShelterCustody(page, child, s.custodyFrom);
}

/**
 * Increment 241: a petition for several children is one petition per child (one group), so each
 * child's petition gets its Court Petition ID (Edit), the child's court case number, and the shelter
 * care hearing under it, scheduled and then concluded.
 */
async function courtForChild(page: Page, child: string, s: CourtSteps): Promise<void> {
  await page.getByRole('button', { name: new RegExp(`^Edit the .* petition of ${child}$`) }).click();
  const edit = page.getByRole('group', { name: 'Edit petition details' });
  await edit.getByLabel('Court petition ID').fill(`SYN-JV-${Date.now() % 100000}`);
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Petition details saved successfully').first()).toBeVisible();
  await page.getByRole('button', { name: /^Court case numbers/ }).click();
  const numbers = page.getByRole('dialog', { name: 'Court case numbers' });
  await numbers.getByLabel(/^Client/).selectOption({ label: child });
  await numbers.getByLabel(/^Court case number/).fill(`SYN-CC-${Date.now() % 100000}`);
  await numbers.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Court case number saved successfully').first()).toBeVisible();
  await numbers.getByRole('button', { name: 'Close' }).click();
  const schedule = page.getByRole('group', { name: 'Schedule hearing' });
  const at = localInput(s.hearingHoursAgo);
  // One petition per child: the option reads "<type> · <child> · Court petition ID …".
  await pickWorker(schedule.getByLabel(/^Court petition/), child);
  // The court case numbers offered are those of the petition's clients: this child's.
  await schedule.getByLabel('Court case number').selectOption({ index: 1 });
  await schedule.getByLabel(/^Scheduled hearing type/).selectOption('shelter');
  await schedule.getByLabel(/^Hearing date/).fill(at.slice(0, 10));
  await schedule.getByLabel(/^Hearing time/).fill(at.slice(11, 16));
  await schedule.getByRole('button', { name: 'Add hearing' }).click();
  await expect(page.getByText('Hearing details saved successfully').first()).toBeVisible();
  await page
    .getByRole('region', { name: 'Hearings' })
    .getByRole('row')
    .filter({ hasText: child })
    .filter({ hasText: 'Shelter care' })
    .filter({ hasText: 'Scheduled' })
    .getByRole('button', { name: /^Update the shelter care hearing/ })
    .first()
    .click();
  await page.getByLabel(/^Hearing notes/).fill('SYN: shelter care granted; adjudication set.');
  await page.getByLabel(/^Hearing status/).selectOption('held');
  await page.getByLabel('Held on').fill(at);
  const another = page.getByRole('group', { name: 'Is there another court hearing scheduled?' });
  if (s.nextHearingInDays) {
    await another.getByLabel('Yes').check();
    const next = new Date(Date.now() + s.nextHearingInDays * 86_400_000).toISOString().slice(0, 10);
    await page.getByLabel(/^Next hearing date/).fill(next);
    await page.getByLabel(/^Next hearing type/).selectOption('adjudicatory');
  } else await another.getByLabel('No').check();
  await page.getByRole('button', { name: 'Update', exact: true }).click();
  await expect(page.getByText('Hearing details saved successfully').first()).toBeVisible();
}

/** OOH-14: the child first, then + Add, "Shelter care order to agency" and the begin date. */
export async function addShelterCustody(page: Page, child: string, from: string): Promise<void> {
  await page.getByLabel('Child', { exact: true }).selectOption({ label: child });
  await page.getByRole('button', { name: 'Add legal custody' }).click();
  const custody = page.getByRole('group', { name: /Add legal custody/ });
  await custody.getByLabel(/^Legal custody/).selectOption('shelter-care-agency');
  await custody.getByLabel(/^Begin date/).fill(from);
  await custody.getByRole('button', { name: 'Add information' }).click();
  await expect(page.getByText('Court - Legal custody saved successfully')).toBeVisible();
}

export interface RemovalSteps {
  readonly children: readonly string[];
  readonly caregiver: string;
  /** datetime-local of the removal. */
  readonly removedAt: string;
  readonly entry: string;
  readonly circumstances: readonly string[];
  readonly efforts: readonly string[];
  /** Asked when the chosen efforts say none could be made (casework.reasonable-efforts-reason). */
  readonly reasonNotMade?: string;
  /** Save the Disability Details band on its own (OOH-21). */
  readonly saveDisabilities?: boolean;
  readonly shot?: string;
}

/**
 * Increments 228 and 242 (B4, OOH-16 to OOH-23): tick the children, fill the B4 removal form (Judicial
 * determination pre-selected), the Disability Details band and the Shelter Authorization sub-section,
 * then SEND FOR APPROVAL and OK on the blocking "Removal Start Date Checklist" pop-up.
 */
export async function recordRemoval(page: Page, caseUrl: string, s: RemovalSteps): Promise<void> {
  await removalTab(page, caseUrl, 'Child Removal');
  const cards = page.getByRole('group', { name: 'Children on this case: tick the children to remove' });
  for (const child of s.children) await cards.getByRole('checkbox', { name: child, exact: true }).check();
  const form = page.locator('form').filter({ has: page.getByRole('group', { name: /^Record a removal/ }) });
  await expect(form.getByRole('status').filter({ hasText: s.children[0]! })).toBeVisible();
  await expect(form.getByRole('radio', { name: 'Judicial determination' })).toBeChecked();
  await form.getByLabel(/^Removal Date/).fill(s.removedAt.slice(0, 10));
  await form.getByLabel(/^Removal Time/).fill(s.removedAt.slice(11, 16));
  await form.getByLabel('Environment at Removal').selectOption('parent');
  await form.getByLabel('Family Structure').selectOption('single-female');
  await form.getByLabel(/^Where is the child going to be placed on entry\?/).selectOption(s.entry);
  for (const c of s.circumstances)
    await form.getByRole('group', { name: c, exact: true }).getByLabel('Applies', { exact: true }).check();
  await form.getByLabel('Primary Caregiver', { exact: true }).selectOption({ label: s.caregiver });
  const address = form.getByLabel(/^Address of Primary Caregiver/);
  if (!(await address.inputValue())) await address.fill('1 SYN Way, SYN Town');
  await form
    .getByRole('group', { name: /^Address Verified/ })
    .getByLabel('Yes', { exact: true })
    .check();
  await form
    .getByRole('group', { name: /^Child Home Address Same as Primary Caregiver/ })
    .getByLabel('Yes', { exact: true })
    .check();
  await form.getByLabel('Factors at Removal').fill('SYN: the child was found alone at home.');
  const efforts = form.getByRole('group', { name: /^Reasonable efforts made to prevent child removal/ });
  for (const e of s.efforts) await efforts.getByLabel(e, { exact: true }).check();
  if (s.reasonNotMade)
    await form.getByLabel(/^Reason for not making reasonable efforts/).selectOption(s.reasonNotMade);
  await form.getByLabel(/^Narrative/).fill('SYN: removed after the child was found alone at home.');
  const noUnsafe = form.getByLabel(/^Why there is no unsafe safety decision/);
  if (await noUnsafe.isVisible())
    await noUnsafe.fill('SYN: police removal at night before the safety assessment.');
  const band = form.getByRole('group', { name: 'Disability Details' });
  await band
    .getByRole('group', { name: /^Does the child have a health, behavioral, or mental health condition/ })
    .getByLabel('Exam or assessment conducted and none of the conditions apply')
    .check();
  if (s.saveDisabilities) {
    await band.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Disabilities Saved successfully')).toBeVisible();
  }
  await form.getByRole('tab', { name: 'Shelter Authorization' }).click();
  await form
    .getByRole('group', { name: /^Shelter Authorization completed\?/ })
    .getByLabel('Yes', { exact: true })
    .check();
  await form
    .getByRole('group', { name: /^Completed by/ })
    .getByLabel('Uploaded Manually')
    .check();
  await form.getByRole('button', { name: 'Send for approval', exact: true }).click();
  const checklist = page.getByRole('dialog', { name: 'Removal Start Date Checklist' });
  await expect(checklist).toBeVisible();
  if (s.shot) await shot(page, s.shot);
  // OOH-23: every item met (custody, age, citizenship, birth date) or nothing is sent.
  await expect(checklist.getByText(/^\s*Every item is complete/)).toBeVisible();
  await checklist.getByRole('button', { name: 'OK' }).click();
  await expect(
    page.getByText(/Child Removal Information sent to supervisor for approval/).first(),
  ).toBeVisible();
}

/** Increment 242 (OOH-24): the supervisor's Removal Status Review on the removal: APPROVE each. */
export async function approveRemovalsOnCase(sup: Page, caseUrl: string, count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    await removalTab(sup, caseUrl, 'Child Removal');
    const review = sup.getByRole('region', { name: 'Removal Status Review' });
    const approve = review.getByRole('button', { name: 'Approve', exact: true });
    await expect(approve.first()).toBeVisible();
    await approve.first().click();
    await expect(sup.getByText('Child removal approved successfully').first()).toBeVisible();
  }
  await expect(
    sup
      .getByRole('region', { name: 'Removal Status Review' })
      .getByRole('button', { name: 'Approve', exact: true }),
  ).toHaveCount(0);
}

/** OOH-25 (increment 234): the Overview's parent prompt adds the Auxiliary services assignment. */
export async function addParentProgram(page: Page, caseUrl: string, parent: string): Promise<void> {
  await caseTab(page, caseUrl, 'Overview');
  await expect(page.getByText('Program assignment for the parents')).toBeVisible();
  await page.getByRole('button', { name: `Add assignment for ${parent}` }).click();
  const dialog = page.getByRole('dialog', { name: /^(Program Assignment Alert|Add assignment)$/ });
  await expect(dialog).toBeVisible();
  // The parent's open CPS assignment asks first (B5 alert): Continue.
  if (await dialog.getByRole('heading', { name: 'Program Assignment Alert' }).isVisible())
    await dialog.getByRole('button', { name: 'Continue' }).click();
  const add = page.getByRole('dialog', { name: 'Add assignment' });
  await expect(add.getByLabel(/^Program Area/)).toHaveValue('auxiliary-services');
  await add.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(`Program assignment added for ${parent}.`).first()).toBeVisible();
}

export interface PlacementSteps {
  readonly children: readonly string[];
  readonly provider: string;
  /** Search Provider (B6) by sector and Provider ID or name; or the needs match's Choose. */
  readonly search: { sector: 'public' | 'private'; providerId?: string; providerName?: string } | 'match';
  readonly structure: string;
  readonly relationship: string;
  readonly startAt: string;
  readonly justification: string;
  readonly shot?: string;
}

/**
 * Increments 228 and 243 (B6, OOH-26 to OOH-30): tick the children, + Add, Create a Placement, the
 * placement categories, Search Provider, Select and Next (or Choose in the needs match), then Add
 * Provider: response, structure, rate category, Begin date and time, the least restrictive
 * explanation, luggage; Send for approval and the "Placement added successfully" next steps.
 */
export async function addPlacement(page: Page, caseUrl: string, s: PlacementSteps): Promise<void> {
  await removalTab(page, caseUrl, 'Placement');
  const cards = page.getByRole('group', { name: 'Children on this case: tick the children, then Add' });
  for (const child of s.children) await cards.getByRole('checkbox', { name: child, exact: true }).check();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: /^Add for / });
  await chooser.getByRole('radio', { name: 'Create a Placement for the child/children' }).check();
  await chooser.getByRole('button', { name: 'Continue' }).click();
  const panel = page.getByRole('region', { name: 'New placement' });
  await expect(panel.getByRole('complementary', { name: 'Placement categories' })).toBeVisible();
  if (s.search === 'match') {
    await panel.getByText('Find a placement by the child’s needs').click();
    await panel.getByRole('button', { name: `Choose ${s.provider}` }).click();
  } else {
    const search = panel.getByRole('group', { name: 'Search provider' });
    await search.getByLabel(s.search.sector === 'public' ? 'Public' : 'Private', { exact: true }).check();
    if (s.search.providerId) await search.getByLabel('Provider ID').fill(s.search.providerId);
    if (s.search.providerName) await search.getByLabel('Provider name').fill(s.search.providerName);
    await search.getByRole('button', { name: 'Search' }).click();
    await panel.getByRole('radio', { name: `Select ${s.provider}`, exact: true }).check();
    await panel.getByRole('button', { name: /^Next/ }).click();
  }
  const form = panel.getByRole('group', { name: /^Create a placement for / });
  await expect(form.getByRole('region', { name: 'Placement details' })).toContainText(s.provider);
  await form
    .getByRole('group', { name: /^Response accepted/ })
    .getByLabel('Yes', { exact: true })
    .check();
  const structure = form.getByLabel(/^Placement structure/);
  if (!(await structure.inputValue())) await structure.selectOption(s.structure);
  await expect(form.getByText(/Rate category:/)).toBeVisible();
  await form.getByLabel(/^Begin date/).fill(s.startAt.slice(0, 10));
  await form.getByLabel(/^Begin time/).fill(s.startAt.slice(11, 16));
  await form.getByLabel('Relationship to child').selectOption(s.relationship);
  await form.getByLabel(/least restrictive placement/).fill(s.justification);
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
  await expect(added.getByText(/Sent to the supervisor for approval/)).toBeVisible();
  await expect(added.getByText('Court order upload')).toBeVisible();
  if (s.shot) await shot(page, s.shot);
  await added.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByText('Placement added successfully').first()).toBeVisible();
}

/** The custody begin date: the day of the removal, in the agency's calendar (two days back is safe). */
export const custodyFrom = () => agencyDay(2);
