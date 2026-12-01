import { expect, type Locator, type Page } from '@playwright/test';
import { removalTab } from './live-session';

/**
 * Demo validation of the "Out of Home Services" videos, first half (spec part A OOH-16 to OOH-24, spec
 * part B, B4): the checks of the Child Removal form the straight walk does not make. The labels,
 * options and defaults of B4; the "Please fill required field" list; the blocking Removal Start Date
 * Checklist with an item not met; and the supervisor's REJECT, which needs a comment and returns the
 * removal to the worker. Synthetic data only.
 */

/** The removal form (a new removal: the children ticked on the cards above it). */
export const removalForm = (page: Page): Locator =>
  page.locator('form').filter({ has: page.getByRole('group', { name: /^Record a removal/ }) });

const optionLabels = async (select: Locator) =>
  (await select.locator('option').allTextContents()).map((t) => t.trim());

/** B4 "Where is the child going to be placed on entry?": the video's list, in its order. */
const PLACED_ON_ENTRY = [
  'Adult Correctional Facility',
  'Agency Foster Home',
  'Detention',
  'Group Home',
  'Kinship Home (Relative or "Fictive Kin")',
  'Medical Hospital',
];
/** B4 "Reasonable efforts made to prevent child removal": the video's values and its two statements. */
const EFFORTS = [
  'Child Care',
  'Child Oriented Activity',
  'Chore Services',
  'Day Care',
  'Domestic Violence Services',
  'Emergency Assistance',
  'Due to an alleged emergency situation, removal from the home is reasonable under the circumstances',
  'Due to the Emergent Nature of the Situation, Reasonable Efforts could not be made',
];
/** B4 "Reason for not making reasonable efforts": the video's four options. */
const NO_EFFORTS_REASONS = [
  'Aggravated circumstances exists',
  'Imminent danger exists',
  'Safety Influences exists and can not be controlled with an in-home safety plan',
  'Youth and/or community safety influences exist and cannot be controlled by in-home safety plan',
];
/** B4 Disability Details: the eleven items, each Yes / No / Unknown. */
const DISABILITIES = [
  'ADHD',
  'Autism Spectrum Disorder',
  'Developmental Delay',
  'Developmental Disability',
  'Hearing Impairment and Deafness',
  'Intellectual Disability',
  'Mental/Emotions Disorder',
  'Orthopedic Impairment or Other Physical Condition',
  'Other Diagnosed Condition',
  'Serious Mental Disorders',
  'Visual Impairment and Blindness',
];

/**
 * B4, on the empty form of the ticked children: the sub-sections, the three removal types with
 * Judicial determination pre-selected, the lists, the 33 circumstances all "Does not Apply" by
 * default, the conditional questions, and "Please fill required field" on SEND with nothing filled
 * (OOH-22: nothing is saved or sent). Leaves the form as it found it.
 */
export async function expectRemovalFormRows(page: Page, caseUrl: string, child: string): Promise<void> {
  await removalTab(page, caseUrl, 'Child Removal');
  const cards = page.getByRole('group', { name: 'Children on this case: tick the children to remove' });
  // B4 child cards: "Not Removed" until a removal is approved.
  await expect(cards.getByRole('listitem').filter({ hasText: child })).toContainText('Not Removed');
  await cards.getByRole('checkbox', { name: child, exact: true }).check();
  const form = removalForm(page);
  for (const tab of ['Removal', 'Shelter Authorization', 'Audit Log'])
    await expect(form.getByRole('tab', { name: tab, exact: true })).toBeVisible();
  const types = form.getByRole('group', { name: /^Removal Type/ });
  await expect(types.getByRole('radio')).toHaveCount(3);
  for (const t of ['Judicial determination', 'Voluntary placement', 'Safe haven'])
    await expect(types.getByRole('radio', { name: t })).toBeVisible();
  await expect(types.getByRole('radio', { name: 'Judicial determination' })).toBeChecked();
  for (const label of [
    'Environment at Removal',
    'Family Structure',
    'Primary Caregiver',
    'Secondary Caregiver',
  ])
    await expect(form.getByLabel(label, { exact: true })).toBeVisible();
  const entry = await optionLabels(form.getByLabel(/^Where is the child going to be placed on entry\?/));
  expect(entry.slice(1, 1 + PLACED_ON_ENTRY.length)).toEqual(PLACED_ON_ENTRY);

  // Circumstances: the instruction, 33 rows, every one "Does not Apply" until the worker says otherwise.
  const circumstances = form.getByRole('group', { name: /^Circumstances At Removal/ });
  await expect(
    circumstances.getByText(
      'Please review the following list of Circumstances at Removal and select ALL that apply to this child.',
    ),
  ).toBeVisible();
  await expect(circumstances.getByRole('radio', { name: 'Applies', exact: true })).toHaveCount(33);
  await expect(
    circumstances.getByRole('radio', { name: 'Does not Apply', exact: true, checked: true }),
  ).toHaveCount(33);
  for (const row of ['Abandonment', 'Sex Trafficking', 'Whereabouts Unknown'])
    await expect(circumstances.getByRole('group', { name: row, exact: true })).toBeVisible();

  // Child Removed From: the physical address is asked only after "No".
  const same = form.getByRole('group', { name: /^Child Home Address Same as Primary Caregiver/ });
  const physical = form.getByLabel('Physical address from where child was removed');
  await expect(physical).toBeHidden();
  await same.getByLabel('No', { exact: true }).check();
  await expect(physical).toBeVisible();
  await same.getByLabel('Yes', { exact: true }).check();
  await expect(physical).toBeHidden();

  // Reasonable efforts (multi-select); the reason is asked only by the "could not be made" statement.
  const efforts = form.getByRole('group', { name: /^Reasonable efforts made to prevent child removal/ });
  for (const e of EFFORTS) await expect(efforts.getByLabel(e, { exact: true })).toBeVisible();
  const reason = form.getByLabel(/^Reason for not making reasonable efforts/);
  await expect(reason).toBeHidden();
  const emergent = efforts.getByLabel(EFFORTS[EFFORTS.length - 1]!, { exact: true });
  await emergent.check();
  await expect(reason).toBeVisible();
  expect((await optionLabels(reason)).slice(1)).toEqual(NO_EFFORTS_REASONS);
  await emergent.uncheck();
  await expect(reason).toBeHidden();

  // Disability Details: GET HISTORY, the two answers, the eleven items and the reset confirmation.
  const band = form.getByRole('group', { name: 'Disability Details' });
  await expect(band.getByRole('button', { name: 'Get history' })).toBeVisible();
  const diagnosed = band.getByRole('group', {
    name: /^Does the child have a health, behavioral, or mental health condition diagnosed\?/,
  });
  await diagnosed.getByLabel('Select Disability').check();
  await expect(band.getByText('Please answer all the questions below.')).toBeVisible();
  for (const d of DISABILITIES) await expect(band.getByRole('group', { name: d, exact: true })).toBeVisible();
  const adhd = band.getByRole('group', { name: 'ADHD', exact: true });
  for (const a of ['Yes', 'No', 'Unknown']) await expect(adhd.getByLabel(a, { exact: true })).toBeVisible();
  await adhd.getByLabel('Yes', { exact: true }).check();
  await diagnosed.getByLabel('Exam or assessment conducted and none of the conditions apply').check();
  const reset = page.getByRole('dialog', { name: 'Reset the disabilities?' });
  await expect(reset).toContainText(
    "This action will reset all individual disabilities marked as 'Yes/Unknown' to 'No', Are you sure you want to proceed?",
  );
  await reset.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(adhd.getByLabel('No', { exact: true })).toBeChecked();

  // Shelter Authorization: "Completed by" is asked only after Yes.
  await form.getByRole('tab', { name: 'Shelter Authorization' }).click();
  const completedBy = form.getByRole('group', { name: /^Completed by/ });
  await expect(completedBy).toBeHidden();
  await form
    .getByRole('group', { name: /^Shelter Authorization completed\?/ })
    .getByLabel('Yes', { exact: true })
    .check();
  for (const o of ['Uploaded Manually', 'Uploaded via System'])
    await expect(completedBy.getByLabel(o, { exact: true })).toBeVisible();
  await expect(form.getByRole('button', { name: 'Save as draft' })).toBeVisible();

  // OOH-22: SEND with required fields empty lists them; nothing is saved (no checklist pop-up).
  await form.getByRole('button', { name: 'Send for approval', exact: true }).click();
  const missing = page.getByRole('alert').filter({ hasText: 'Please fill required field' });
  // The date and time are pre-filled with now; the empty required answers are listed, each a link.
  for (const field of [
    'Where is the child going to be placed on entry?',
    'Circumstances At Removal',
    'Address Verified',
    'Reasonable efforts made to prevent child removal',
    'Narrative',
    // Shelter Authorization completed? was answered Yes above: its "Completed by" is still missing.
    'Completed by',
  ])
    await expect(
      missing.getByRole('link', { name: new RegExp(`^${field.replace('?', '\\?')}`) }),
    ).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Removal Start Date Checklist' })).toBeHidden();
  await cards.getByRole('checkbox', { name: child, exact: true }).uncheck();
}

export interface RemovalAnswers {
  readonly child: string;
  readonly caregiver: string;
  /** datetime-local of the removal. */
  readonly removedAt: string;
  readonly entry: string;
  readonly circumstances: readonly string[];
  readonly efforts: readonly string[];
}

/** Fills the B4 form for one ticked child, without the Disability Details Save, up to SEND FOR APPROVAL. */
async function fillRemoval(page: Page, s: RemovalAnswers): Promise<Locator> {
  const cards = page.getByRole('group', { name: 'Children on this case: tick the children to remove' });
  await cards.getByRole('checkbox', { name: s.child, exact: true }).check();
  const form = removalForm(page);
  await form.getByLabel(/^Removal Date/).fill(s.removedAt.slice(0, 10));
  await form.getByLabel(/^Removal Time/).fill(s.removedAt.slice(11, 16));
  await form.getByLabel('Environment at Removal').selectOption('parent');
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
  const efforts = form.getByRole('group', { name: /^Reasonable efforts made to prevent child removal/ });
  for (const e of s.efforts) await efforts.getByLabel(e, { exact: true }).check();
  await form.getByLabel(/^Narrative/).fill('SYN: removed after the family lost its housing.');
  await form
    .getByRole('group', { name: 'Disability Details' })
    .getByLabel('Exam or assessment conducted and none of the conditions apply')
    .check();
  await form.getByRole('tab', { name: 'Shelter Authorization' }).click();
  await form
    .getByRole('group', { name: /^Shelter Authorization completed\?/ })
    .getByLabel('No', { exact: true })
    .check();
  return form;
}

/**
 * OOH-23 (B4): SEND FOR APPROVAL with a checklist item not met. The pop-up shows the item as not
 * done, OK sends nothing, and the removal stays a draft the worker can send later.
 */
export async function sendRemovalBlocked(
  page: Page,
  caseUrl: string,
  s: RemovalAnswers,
  unmet: string,
): Promise<void> {
  await removalTab(page, caseUrl, 'Child Removal');
  const form = await fillRemoval(page, s);
  await form.getByRole('button', { name: 'Send for approval', exact: true }).click();
  const checklist = page.getByRole('dialog', { name: 'Removal Start Date Checklist' });
  const items = checklist.getByRole('listitem');
  await expect(items).toHaveCount(4);
  await expect(items.filter({ hasText: unmet })).toContainText('Not done:');
  await expect(items.filter({ hasText: 'child has an active legal custody record' })).toContainText('Done:');
  await expect(items.filter({ hasText: 'child is not over the age of 18' })).toContainText('Done:');
  await expect(items.filter({ hasText: 'birth date on or before removal date' })).toContainText('Done:');
  await expect(checklist).toContainText('Nothing has been sent.');
  await checklist.getByRole('button', { name: 'OK' }).click();
  await expect(
    page.getByText(/Not sent: complete the Removal Start Date Checklist first\./).first(),
  ).toBeVisible();
  await expect(removalEpisode(page, s.child)).toContainText('Draft');
}

/** The removal's own block on the Child Removal tab ("<child> · removal 1"). */
export const removalEpisode = (page: Page, child: string): Locator =>
  page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: new RegExp(`^${child} · removal`) }) });

/** The draft or returned removal's own SEND FOR APPROVAL: every checklist item is met now, OK sends it. */
export async function sendSavedRemoval(page: Page, caseUrl: string, child: string): Promise<void> {
  await removalTab(page, caseUrl, 'Child Removal');
  await removalEpisode(page, child).getByRole('button', { name: 'Send for approval', exact: true }).click();
  const checklist = page.getByRole('dialog', { name: 'Removal Start Date Checklist' });
  await expect(checklist.getByText(/^\s*Every item is complete/)).toBeVisible();
  await checklist.getByRole('button', { name: 'OK' }).click();
  await expect(
    page.getByText(/Child Removal Information sent to supervisor for approval/).first(),
  ).toBeVisible();
  await expect(removalEpisode(page, child)).toContainText('Waiting for the supervisor');
}

/**
 * OOH-24 (B4): the supervisor's REJECT needs a comment ("Please fill required field" without one) and
 * returns the removal to the worker, who sees the comment and can change and send it again.
 */
export async function rejectRemoval(sup: Page, worker: Page, caseUrl: string, child: string): Promise<void> {
  const comment = 'SYN: add the address the child was removed from.';
  await removalTab(sup, caseUrl, 'Child Removal');
  const review = removalEpisode(sup, child).getByRole('region', { name: 'Removal Status Review' });
  await expect(review.getByRole('heading', { name: 'Removal History' })).toBeVisible();
  await review.getByRole('button', { name: 'Reject', exact: true }).click();
  const reject = review.getByRole('group', { name: 'Reject the removal' });
  await reject.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(review.getByRole('alert').filter({ hasText: 'Please fill required field' })).toBeVisible();
  await reject.getByLabel(/^Comment/).fill(comment);
  await reject.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(sup.getByText('Child removal rejected and returned to the worker.').first()).toBeVisible();
  // Back with the worker: the comment shows, the child is still not removed, and it can be changed.
  await removalTab(worker, caseUrl, 'Child Removal');
  const episode = removalEpisode(worker, child);
  await expect(episode).toContainText(comment);
  await expect(episode.getByRole('button', { name: 'Change the removal details' })).toBeVisible();
  await expect(
    worker
      .getByRole('group', { name: 'Children on this case: tick the children to remove' })
      .getByRole('listitem')
      .filter({ hasText: child }),
  ).toContainText('Not Removed');
}
