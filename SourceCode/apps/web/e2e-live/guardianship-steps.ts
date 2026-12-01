import { expect, type Page } from '@playwright/test';
import { drawSignature } from './gap-steps';
import { agencyDay, caseTab, removalTab } from './live-session';

/**
 * Increment 286: the guardianship planning steps of the live walk (gap analysis §2.1, rows GAP1–GAP4),
 * through the real UI. Synthetic data only.
 */

/** The step's link in the planning stepper and the status it shows. */
export async function expectStep(page: Page, step: string, status: string | RegExp): Promise<void> {
  const link = page.getByRole('navigation', { name: 'Guardianship planning steps' }).getByRole('link', {
    name: new RegExp(`^${step} `),
  });
  await expect(link).toContainText(status);
}

/**
 * GAP1-5…1-17: Add Permanency Plan for the child: primary "Guardianship by a relative", concurrent
 * "Guardianship by a non-relative", parent 1, why the goals higher in the order were ruled out; Save;
 * the ten plan questions and "Court order received and uploaded"; Submit.
 */
export async function guardianshipPlan(page: Page, caseUrl: string, child: string, parent: string) {
  await caseTab(page, caseUrl, 'Permanency');
  await page.getByRole('button', { name: 'Add Permanency Plan' }).click();
  const add = page.getByRole('group', { name: 'Add Permanency Plan' });
  await add.getByLabel(/^Child/).selectOption({ label: child });
  await add.getByLabel(/^Primary Permanency Plan/).selectOption({ label: 'Guardianship by a relative' });
  await add
    .getByLabel(/^Concurrent Permanency Plan/)
    .selectOption({ label: 'Guardianship by a non-relative' });
  await add.getByLabel(/^Parent 1 Name/).selectOption({ label: parent });
  await add
    .getByRole('textbox', { name: 'Why goals higher in the order of preference were ruled out' })
    .fill('SYN: reunification and adoption were ruled out; the relatives care for the child.');
  await add.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Permanency plan saved.')).toBeVisible();
  for (let n = 1; n <= 10; n++) {
    const q = page.getByRole('group', { name: `Question ${n}`, exact: true });
    if (n === 1 || n === 7 || n === 9) await q.getByLabel('Yes', { exact: true }).check();
    else await q.getByRole('textbox').first().fill(`SYN: answer to question ${n}.`);
    await q
      .getByRole('textbox', { name: /^Explanation required/ })
      .fill(`SYN: explanation for question ${n}.`);
  }
  await page.getByLabel('Court order received and uploaded').check();
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Permanency plan sent to your supervisor.')).toBeVisible();
  await expect(page.getByText(/is with your supervisor for review\./)).toBeVisible();
}

/**
 * GAP1-31…1-45 (Q4): the approved plan's review is due 180 days after the removal; Proceed opens
 * guardianship planning, "Start guardianship planning" opens the Application step.
 */
export async function proceedToPlanning(page: Page, caseUrl: string, child: string): Promise<string> {
  await caseTab(page, caseUrl, 'Permanency');
  const grid = page.getByRole('table', { name: 'Permanency plans' });
  const row = grid.getByRole('row').filter({ hasText: child }).first();
  await expect(row).toContainText('Current plan');
  await expect(row).toContainText(/days overdue|Due/);
  await row.getByRole('button', { name: `Proceed to guardianship planning for ${child}` }).click();
  await expect(
    page.getByRole('heading', { name: `Guardianship planning · ${child}`, level: 1 }).first(),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Start guardianship planning' }).click();
  await page.waitForURL(/\/guardianship\/[^/]+\/application$/);
  await expectStep(page, 'Application', 'Not started');
  return page.url().replace(/\/application$/, '');
}

export interface ApplicationSteps {
  readonly guardians: readonly [string, string];
  readonly kinId: string;
  readonly meetingDaysAgo: number;
  readonly signedDaysAgo: number;
  /** The secondary guardian's own home (provider ID), chosen with the provider search (279). */
  readonly secondary?: { readonly name: string; readonly externalId: string };
}

/**
 * GAP1-18…1-25: guardians pre-filled from the placement provider (applicant and co-applicant),
 * relationships, successor guardian, the 17 acknowledgements, the planning meeting, approved kinship
 * placement, signature dates, the three signature pads; Submit for approval.
 */
export async function guardianshipApplication(page: Page, base: string, a: ApplicationSteps) {
  await page.goto(`${base}/application`);
  const app = page.getByRole('region', { name: 'Guardianship application' });
  await expect(app.getByRole('region', { name: 'Primary guardian' })).toContainText(a.guardians[0]);
  await expect(app.getByRole('region', { name: 'Primary guardian' })).toContainText(a.kinId);
  await expect(app.getByRole('region', { name: 'Secondary guardian' })).toContainText(a.guardians[1]);
  if (a.secondary) {
    await app.getByRole('button', { name: 'Choose another provider for the secondary guardian' }).click();
    const search = page.getByRole('dialog', { name: 'Provider search: secondary guardian' });
    const by = search.getByRole('group', { name: 'Search provider' });
    await by.getByLabel('Public', { exact: true }).check();
    await by.getByLabel('Provider ID').fill(a.secondary.externalId);
    await by.getByRole('button', { name: 'Search' }).click();
    await search.getByRole('radio', { name: `Select ${a.secondary.name}`, exact: true }).check();
    await search.getByRole('button', { name: /^Next/ }).click();
    await expect(app.getByRole('region', { name: 'Secondary guardian' })).toContainText(
      a.secondary.externalId,
    );
  }
  await app
    .getByRole('combobox', { name: /^Primary guardian relationship/ })
    .selectOption({ label: 'Maternal Aunt' });
  await app
    .getByRole('combobox', { name: 'Secondary guardian relationship' })
    .selectOption({ label: 'Maternal Uncle' });
  await app.getByRole('textbox', { name: 'Successor guardian', exact: true }).fill('SYN Successor Guardian');
  const acks = app.getByRole('group', { name: 'Eligibility acknowledgements' }).getByRole('checkbox');
  await expect(acks).toHaveCount(17);
  for (const c of await acks.all()) await c.check();
  await app.getByRole('textbox', { name: /^Date of planning meeting/ }).fill(agencyDay(a.meetingDaysAgo));
  await app.getByRole('checkbox', { name: 'I am an approved kinship placement' }).check();
  const signed = agencyDay(a.signedDaysAgo);
  await app.getByRole('textbox', { name: /^Primary guardian date/ }).fill(signed);
  await app.getByRole('textbox', { name: 'Secondary guardian date' }).fill(signed);
  await app.getByRole('textbox', { name: /^Director or designee date/ }).fill(signed);
  await app.getByRole('button', { name: 'Save the application' }).click();
  await expect(page.getByText('Application saved.', { exact: true })).toBeVisible();
  const sig = app.getByRole('group', { name: 'Signatures' });
  // The director's name first: the guardians' names come from the application.
  await sig.getByRole('textbox', { name: "Signer's name" }).nth(2).fill('SYN Agency Director');
  for (const who of ['Primary guardian', 'Guardian two', 'Director or designee']) {
    await drawSignature(page, sig.getByRole('img', { name: `${who} signature drawing area` }));
    await sig.getByRole('button', { name: `Save the signature (${who} signature)` }).click();
    await expect(sig.getByRole('img', { name: new RegExp(`^${who} signature of `) })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Application sent to the supervisor for approval.')).toBeVisible();
  await expect(app).toContainText('Approval status: Review');
  await expectStep(page, 'Application', 'Waiting for the supervisor');
}

/**
 * GAP1-46…2-4: the agreement: end date = 18th birthday, Title IV-E type, signature dates and pads
 * of guardian one, guardian two and the director, the finalization checklist (cash assistance
 * (TANF) and its amount, the income-assistance agency notified and when, child support); Submit for
 * approval. The start waits for the court's order of custody and guardianship.
 */
export async function guardianshipAgreement(page: Page, base: string, signedDaysAgo: number) {
  await page.goto(`${base}/agreement`);
  const r = page.getByRole('region', { name: '2. Agreement' });
  await expect(r.getByRole('textbox', { name: 'Start date' })).toHaveValue(
    'Set from the order of custody and guardianship',
  );
  const type = r.getByRole('combobox', { name: /^Assistance agreement type/ });
  await expect(type.locator('option')).toHaveCount(3);
  await type.selectOption({ label: 'Title IV-E Guardianship Assistance Agreement' });
  const signed = agencyDay(signedDaysAgo);
  await r.getByRole('textbox', { name: /^Guardian one date/ }).fill(signed);
  await r.getByRole('textbox', { name: 'Guardian two date' }).fill(signed);
  await r.getByRole('textbox', { name: /^Agency director or designee date/ }).fill(signed);
  for (const who of ['Guardian one', 'Guardian two', 'Agency director or designee'])
    await drawSignature(page, r.getByRole('img', { name: `${who} signature drawing area` }));
  const fc = r.getByRole('group', { name: 'Finalization checklist' });
  await fc
    .getByRole('group', { name: /^Is the child receiving cash assistance/ })
    .getByRole('radio', { name: 'Yes' })
    .check();
  await fc.getByRole('textbox', { name: /^Cash assistance \(TANF\) amount/ }).fill('125');
  await fc
    .getByRole('group', { name: /^Has the income-assistance agency been notified/ })
    .getByRole('radio', { name: 'Yes' })
    .check();
  await fc
    .getByRole('textbox', { name: /^Date the income-assistance agency was notified/ })
    .fill(agencyDay(signedDaysAgo + 1));
  await fc
    .getByRole('group', { name: /^Relative caregiver notified to contact child support/ })
    .getByRole('radio', { name: 'Yes' })
    .check();
  await fc
    .getByRole('group', { name: /^Child support has been notified/ })
    .getByRole('radio', { name: 'N/A' })
    .check();
  await r.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Agreement submitted for supervisor approval.')).toBeVisible();
  const grid = r.getByRole('table', { name: 'Guardianship agreements' });
  await expect(grid.getByRole('row').nth(1)).toContainText('From the court order');
  await expect(grid.getByRole('row').nth(1)).toContainText('Waiting for the supervisor');
}

/**
 * GAP2-6…2-14: the disclosure checklist: items 1–5 set Yes from the records (read-only), 6–16 Yes,
 * the orientation date after item 8; Save, then Send to the supervisor.
 */
export async function guardianshipDisclosure(page: Page, base: string, orientationDaysAgo: number) {
  await page.goto(`${base}/disclosure`);
  const r = page.getByRole('region', { name: 'Guardianship disclosure checklist' });
  const items = r.getByRole('group', { name: 'Checklist' }).getByRole('group');
  await expect(items).toHaveCount(16);
  for (let i = 0; i < 16; i++) {
    const yes = items.nth(i).getByRole('radio', { name: 'Yes' });
    if (i < 5) {
      await expect(yes).toBeChecked();
      await expect(yes).toBeDisabled();
    } else await yes.check();
  }
  await r.getByRole('textbox', { name: /^Orientation meeting date/ }).fill(agencyDay(orientationDaysAgo));
  const about = r.getByRole('group', { name: 'About the child' });
  await about
    .getByRole('group', { name: /primary guardian\?$/ })
    .getByRole('radio', { name: 'Yes' })
    .check();
  await about
    .getByRole('group', { name: /secondary guardian\?$/ })
    .getByRole('radio', { name: 'Yes' })
    .check();
  await r.getByRole('button', { name: 'Save: Guardianship disclosure checklist' }).click();
  await expect(page.getByText('Guardianship disclosure checklist saved.')).toBeVisible();
  await r.getByRole('button', { name: 'Send to my supervisor: Guardianship disclosure checklist' }).click();
  await expect(page.getByText('Guardianship disclosure checklist sent to your supervisor.')).toBeVisible();
  await expectStep(page, 'Disclosure checklist', 'Waiting for the supervisor');
}

/**
 * GAP2-8, Q6: the closing checklist: the court order, the ended placements and removals, living
 * arrangements and service logs ticked from the records; the worker ticks the home study (the
 * reminder to upload it) and saves, which grants the guardianship.
 */
export async function closingChecklist(page: Page, base: string) {
  await page.goto(`${base}/closing`);
  const r = page.getByRole('region', { name: '4. Closing checklist' });
  for (const item of [
    /^The caregiver is awarded custody and guardianship by the court/,
    /^All placements and removals have been end dated/,
    /^All living arrangements have been end-dated/,
    /^All service logs have been end-dated/,
  ]) {
    await expect(r.getByRole('checkbox', { name: item })).toBeChecked();
    await expect(r.getByRole('checkbox', { name: item })).toBeDisabled();
  }
  await r.getByRole('checkbox', { name: /^Caregiver completed a comprehensive home study/ }).check();
  await expect(
    r.getByText("Please make sure the caregiver's comprehensive home study document is uploaded."),
  ).toBeVisible();
  await r.getByRole('button', { name: 'Save the closing checklist' }).click();
  const confirm = page.getByRole('dialog', { name: 'Save the closing checklist?' });
  await expect(confirm).toContainText('Saving the closing checklist grants the guardianship.');
  await confirm.getByRole('button', { name: 'Save and grant the guardianship' }).click();
  await expect(page.getByText('Closing checklist saved. The guardianship is granted.')).toBeVisible();
  await expectStep(page, 'Subsidy rate', 'Not started');
}

/**
 * GAP2-15…2-18: the subsidy rate: the guardianship start is the court order's date (read-only) and
 * the end the 18th birthday; Add: negotiated rate, begin = start, end = begin + 1 year − 1 day,
 * the monthly amount, negotiated date, notes; Save and send for approval.
 */
export async function subsidyRate(page: Page, base: string, startShown: string, kinId: string) {
  await page.goto(`${base}/subsidy-rate`);
  const r = page.getByRole('region', { name: '5. Subsidy rate' });
  await expect(r.getByRole('definition').filter({ hasText: 'Taken from the court order' })).toContainText(
    startShown,
  );
  await r.getByRole('button', { name: 'Add' }).click();
  const d = page.getByRole('dialog', { name: 'Add subsidy review/rates' });
  await expect(d.getByText('One year less a day; at most 365 days.')).toBeVisible();
  await d.getByRole('combobox', { name: 'Rate type' }).selectOption('negotiated');
  await d.getByRole('textbox', { name: 'Negotiated monthly amount' }).fill('650');
  await d.getByRole('textbox', { name: 'Negotiated date' }).fill(agencyDay(1));
  await d.getByRole('textbox', { name: 'Notes' }).fill('SYN: negotiated with the guardians.');
  await d.getByRole('button', { name: 'Save and send for approval' }).click();
  await expect(page.getByText('Rate submitted for supervisor approval.')).toBeVisible();
  const row = r.getByRole('table', { name: 'Rate list' }).getByRole('row').nth(1);
  await expect(row).toContainText(kinId);
  await expect(row).toContainText('$650.00');
  // Q9: the daily rate is the monthly amount × 12 / 365.
  await expect(row).toContainText('$21.37');
  await expect(row).toContainText('Review');
}

/** GAP4-20: + Annual review: the 10 questions, Completed, the sign dates; Submit for approval. */
export async function annualReview(page: Page, base: string) {
  await page.goto(`${base}/annual-review`);
  const r = page.getByRole('region', { name: '6. Annual review' });
  await r.getByRole('button', { name: 'Annual review' }).click();
  const f = page.getByRole('form', { name: 'Guardianship annual review' });
  const qs = f.getByRole('group', { name: 'Questions' }).getByRole('group');
  await expect(qs).toHaveCount(10);
  // The child is 10: not 18 within a year, no disability, no employment programme.
  for (let i = 0; i < 10; i++)
    await qs
      .nth(i)
      .getByRole('radio', { name: [5, 6, 8].includes(i) ? 'No' : 'Yes' })
      .check();
  await f.getByRole('checkbox', { name: 'Completed' }).check();
  await f.getByRole('textbox', { name: /^Primary caregiver sign date/ }).fill(agencyDay(0));
  await f.getByRole('textbox', { name: /^Director sign date/ }).fill(agencyDay(0));
  await f.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Annual review submitted for supervisor approval.')).toBeVisible();
  await expect(r.getByRole('table', { name: 'Annual reviews' }).getByRole('row').nth(1)).toContainText(
    'Review',
  );
}

/** The re-entry removal (GAP4-6): from the relative guardian's household, on a past day. */
export async function reentryRemoval(page: Page, caseUrl: string, child: string, daysAgo: number) {
  await removalTab(page, caseUrl, 'Child Removal');
  const cards = page.getByRole('group', { name: 'Children on this case: tick the children to remove' });
  await cards.getByRole('checkbox', { name: child, exact: true }).check();
  const form = page.locator('form').filter({ has: page.getByRole('group', { name: /^Record a removal/ }) });
  await expect(form.getByRole('radio', { name: 'Judicial determination' })).toBeChecked();
  await form.getByLabel(/^Removal Date/).fill(agencyDay(daysAgo));
  await form.getByLabel(/^Removal Time/).fill('10:00');
  await form.getByLabel('Environment at Removal').selectOption('relative-guardian');
  await form.getByLabel('Family Structure').selectOption('married-couple');
  await form.getByLabel(/^Where is the child going to be placed on entry\?/).selectOption('foster-home');
  await form
    .getByRole('group', { name: 'Neglect', exact: true })
    .getByLabel('Applies', { exact: true })
    .check();
  await form.getByLabel(/^Address of Primary Caregiver/).fill('12 SYN Provider Way, Synville');
  await form
    .getByRole('group', { name: /^Address Verified/ })
    .getByLabel('Yes', { exact: true })
    .check();
  await form
    .getByRole('group', { name: /^Child Home Address Same as Primary Caregiver/ })
    .getByLabel('Yes', { exact: true })
    .check();
  await form.getByLabel('Factors at Removal').fill('SYN: both guardians were admitted to hospital.');
  await form
    .getByRole('group', { name: /^Reasonable efforts made to prevent child removal/ })
    .getByLabel('Due to the Emergent Nature of the Situation, Reasonable Efforts could not be made', {
      exact: true,
    })
    .check();
  await form.getByLabel(/^Reason for not making reasonable efforts/).selectOption('imminent-danger');
  await form
    .getByLabel(/^Narrative/)
    .fill('SYN: the child re-entered care while the guardians were in hospital.');
  const noUnsafe = form.getByLabel(/^Why there is no unsafe safety decision/);
  if (await noUnsafe.isVisible())
    await noUnsafe.fill('SYN: emergency re-entry; no safety assessment needed.');
  await form
    .getByRole('group', { name: 'Disability Details' })
    .getByRole('group', { name: /^Does the child have a health, behavioral, or mental health condition/ })
    .getByLabel('Exam or assessment conducted and none of the conditions apply')
    .check();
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
  await expect(checklist.getByText(/^\s*Every item is complete/)).toBeVisible();
  await checklist.getByRole('button', { name: 'OK' }).click();
  await expect(
    page.getByText(/Child Removal Information sent to supervisor for approval/).first(),
  ).toBeVisible();
}

/**
 * GAP4-8…4-19: the suspension step's Edit: a new start (or an end), notes; Submit for approval. The
 * approved dates stay in force until the supervisor approves the change (Q11).
 */
export async function changeSuspension(
  page: Page,
  base: string,
  change: { fromDaysAgo?: number; toDaysAgo?: number; note: string },
) {
  await page.goto(`${base}/suspension`);
  const r = page.getByRole('region', { name: '7. Suspension' });
  await r
    .getByRole('button', { name: /^Edit the suspension from/ })
    .first()
    .click();
  const d = r.getByRole('group', { name: /^Suspension details/ });
  if (change.fromDaysAgo !== undefined)
    await d.getByRole('textbox', { name: /^Start date/ }).fill(agencyDay(change.fromDaysAgo));
  if (change.toDaysAgo !== undefined)
    await d.getByRole('textbox', { name: 'End date' }).fill(agencyDay(change.toDaysAgo));
  await d.getByRole('textbox', { name: 'Notes' }).fill(change.note);
  await d.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Suspension details submitted for supervisor approval.')).toBeVisible();
}

/**
 * 279 (client document; no video row): Switch guardian on the Agreement step, possible because both
 * guardians have their own provider ID: effective date, reason; Submit for approval.
 */
export async function switchGuardian(page: Page, base: string, from: string, to: string) {
  await page.goto(`${base}/agreement`);
  await expect(page.getByRole('heading', { name: 'Agreement changes', level: 3 })).toBeVisible();
  await page.getByRole('button', { name: 'Switch guardian' }).click();
  await expect(page.getByRole('textbox', { name: 'From (current primary)' })).toHaveValue(new RegExp(from));
  await expect(page.getByRole('textbox', { name: 'To (new primary)' })).toHaveValue(new RegExp(to));
  await page.getByRole('textbox', { name: /^Effective date/ }).fill(agencyDay(0));
  await page.getByRole('combobox', { name: /^Reason/ }).selectOption('incapacity');
  await page.getByRole('textbox', { name: 'Notes' }).last().fill('SYN: the primary guardian is unwell.');
  await page.getByRole('button', { name: 'Submit for approval' }).first().click();
  await expect(page.getByText('The guardian switch was sent for supervisor approval.')).toBeVisible();
}
