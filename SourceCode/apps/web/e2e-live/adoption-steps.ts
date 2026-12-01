import { expect, type Page } from '@playwright/test';
import { drawSignature, openFromInbox } from './gap-steps';
import { agencyDay, caseTab } from './live-session';

/**
 * Increment 287: the adoption planning steps of the live walk (gap analysis §2.2, rows ADP1–ADP4),
 * through the real UI. Synthetic data only.
 */

const stops = (page: Page) => page.getByRole('tablist', { name: 'Adoption planning steps' });
const subSteps = (page: Page) => page.getByRole('tablist', { name: 'Adoption planning sub-steps' });

/** ADP1-3…1-12: Add Permanency Plan: adoption by a non-relative (concurrent by a relative); Submit. */
export async function adoptionPlan(page: Page, caseUrl: string, child: string, parent: string) {
  await caseTab(page, caseUrl, 'Permanency');
  await page.getByRole('button', { name: 'Add Permanency Plan' }).click();
  const add = page.getByRole('group', { name: 'Add Permanency Plan' });
  await add.getByLabel(/^Child/).selectOption({ label: child });
  await add.getByLabel(/^Primary Permanency Plan/).selectOption({ label: 'Adoption by a non-relative' });
  await add.getByLabel(/^Concurrent Permanency Plan/).selectOption({ label: 'Adoption by a relative' });
  await add.getByLabel(/^Parent 1 Name/).selectOption({ label: parent });
  await add
    .getByRole('textbox', { name: 'Why goals higher in the order of preference were ruled out' })
    .fill('SYN: reunification and placement with relatives were ruled out by the court.');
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
}

/** ADP1-12: Proceed opens adoption planning at the TPR recommendation; returns the page's base URL. */
export async function proceedToAdoption(page: Page, caseUrl: string, child: string): Promise<string> {
  await caseTab(page, caseUrl, 'Permanency');
  const row = page
    .getByRole('table', { name: 'Permanency plans' })
    .getByRole('row')
    .filter({ hasText: child });
  await expect(row.first()).toContainText('Current plan');
  await row
    .first()
    .getByRole('button', { name: `Proceed to adoption planning for ${child}` })
    .click();
  await page.getByRole('button', { name: 'Start adoption planning' }).click();
  await page.waitForURL(/\/adoption\/[^/]+\/tpr-recommendation$/);
  await expect(
    page.getByRole('heading', { name: new RegExp(`^Adoption planning · ${child}`), level: 1 }),
  ).toBeVisible();
  // The starred items wait for the court records.
  await expect(page.getByText('Court records needed first')).toBeVisible();
  return page.url().replace(/\/tpr-recommendation$/, '');
}

/**
 * ADP2-1…2-12: the TPR detail the court order opens for the parent: relationship, service, status
 * and termination (petition and decision dates come from the petition and the order).
 */
export async function tprDetail(page: Page, servedDaysAgo: number) {
  const dialog = page.getByRole('dialog', { name: 'Termination of Parental Rights (TPR) detail' });
  await expect(dialog.getByRole('radio', { name: 'TPR granted' })).toBeChecked();
  await expect(dialog.getByRole('radio', { name: 'Uncontested' })).toBeChecked();
  await expect(dialog.getByRole('textbox', { name: /^TPR petition date/ })).not.toHaveValue('');
  await dialog.getByRole('combobox', { name: 'Relationship' }).selectOption('biological-mother');
  await dialog.getByRole('textbox', { name: 'Date parent served' }).fill(agencyDay(servedDaysAgo));
  await dialog.getByRole('combobox', { name: 'Method of service' }).selectOption('personal');
  await dialog.getByRole('combobox', { name: /^Status/ }).selectOption('terminated');
  await dialog.getByRole('combobox', { name: 'Termination' }).selectOption('without-contact');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
}

/** ADP1-13…1-33: the TPR recommendation: the court items ticked from the records; unknown parent. */
export async function tprRecommendation(page: Page, base: string) {
  await page.goto(`${base}/tpr-recommendation`);
  const f = page.getByRole('form', { name: 'TPR recommendation checklist' });
  for (const item of [
    /^Court order of TPR for parents/,
    /^Petition for TPR sent to court/,
    /^Court hearing occurs/,
    /^Primary permanency plan is adoption/,
  ])
    await expect(f.getByRole('checkbox', { name: item })).toBeChecked();
  await f.getByRole('checkbox', { name: 'Information for either parent is unknown' }).check();
  await f.getByRole('combobox', { name: /^Reason for recommendation/ }).selectOption('neglect');
  await f.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('TPR recommended successfully.')).toBeVisible();
}

/**
 * ADP1-34, ADP2-13…2-20: the TPR stop: add the unknown parent and record their termination. The
 * child already lives in the pre-adoptive home, so the TPR placement alert does not ask.
 */
export async function unknownParentTpr(
  page: Page,
  base: string,
  petitionDaysAgo: number,
  decidedDaysAgo: number,
) {
  await page.goto(`${base}/termination-of-parental-rights`);
  await page.getByRole('button', { name: 'Add the unknown parent' }).click();
  await expect(page.getByText(/Unknown parent added to the case/)).toBeVisible();
  const g = page.getByRole('group', { name: 'Record parental rights' });
  await g.getByRole('combobox', { name: /^Parent/ }).selectOption({ label: 'Unknown parent' });
  await g.getByRole('combobox', { name: 'Relationship' }).selectOption('putative-father');
  await g.getByRole('combobox', { name: 'Method of service' }).selectOption('publication');
  await g.getByRole('radio', { name: 'TPR uncontested' }).check();
  await g.getByRole('textbox', { name: /^TPR petition date/ }).fill(agencyDay(petitionDaysAgo));
  await g.getByRole('textbox', { name: /^TPR decision date/ }).fill(agencyDay(decidedDaysAgo));
  await g.getByRole('combobox', { name: /^Status/ }).selectOption('terminated');
  await g.getByRole('combobox', { name: 'Termination' }).selectOption('without-contact');
  await g.getByRole('textbox', { name: /^Effective on/ }).fill(agencyDay(decidedDaysAgo));
  await g.getByRole('button', { name: 'Record parental rights' }).click();
  await expect(page.getByText('Parental rights recorded.').first()).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'TPR placement alert' })).toHaveCount(0);
}

/**
 * ADP2-21…3-13: the adoption planning sub-steps: Adoption efforts (reasonable efforts, notes, an
 * effort row), Emotional ties (circumstances, the adoptive home by provider search), Narrative,
 * the Applicable child assessment (optional, Q5), Disclosure checklist (20 Yes) sent to the supervisor.
 */
export async function adoptionPlanning(page: Page, base: string, family: string) {
  await page.goto(`${base}/adoption-planning/efforts`);
  await expect(
    page.getByText("Please complete the 'Reasonable efforts' section of the family planning document."),
  ).toBeVisible();
  await page.getByRole('checkbox', { name: /^Reasonable but unsuccessful efforts/ }).check();
  await page.getByRole('textbox', { name: 'Notes' }).fill('SYN: no family came forward without assistance.');
  await page.getByRole('button', { name: 'Add effort' }).click();
  const effort = page.getByRole('dialog', { name: 'Add effort' });
  await effort.getByRole('textbox', { name: 'Effort date (required)' }).fill(agencyDay(30));
  await effort.getByRole('textbox', { name: 'Type of effort' }).fill('SYN state adoption exchange listing');
  await effort.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Effort saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByText('Adoption efforts saved.')).toBeVisible();
  await expect(subSteps(page).getByRole('tab', { name: 'Emotional ties' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('checkbox', { name: /^Child is living with resource parent/ }).check();
  await page.getByRole('checkbox', { name: /^Prospective adoptive family is deeply committed/ }).check();
  await page
    .getByRole('tabpanel', { name: 'Emotional ties' })
    .getByRole('textbox', { name: 'Notes' })
    .fill('SYN: the child is attached to the family.');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const tie = page.getByRole('dialog', { name: 'Add emotional ties' });
  await expect(tie.getByRole('radio', { name: 'Provider' })).toBeChecked();
  await tie.getByRole('textbox', { name: 'Provider name' }).fill(family);
  await tie.getByRole('button', { name: 'Search provider' }).click();
  await tie
    .getByRole('radio', { name: new RegExp(family) })
    .first()
    .check();
  await tie.getByRole('button', { name: 'Select provider' }).click();
  await tie.getByRole('textbox', { name: 'Relationship to child' }).fill('SYN pre-adoptive parents');
  await tie.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Emotional tie saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByText('Emotional ties saved.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: /^Adoption plan begin date/ })).not.toHaveValue('');
  await page
    .getByRole('textbox', { name: /^Bio-psycho-socio-cultural history/ })
    .fill('SYN: healthy child, doing well at school, attached to the family.');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByText('Narrative saved.')).toBeVisible();
  // Q5 (off by default): the assessment is the IV-E unit's; planning does not wait for it.
  const aca = page.getByRole('region', { name: 'Applicable child assessment' });
  await expect(
    aca.getByText('The IV-E unit decides the assessment; the adoption planning does not wait for it.'),
  ).toBeVisible();
  await subSteps(page)
    .getByRole('tab', { name: /^Disclosure checklist/ })
    .click();
  const d = page.getByRole('tabpanel', { name: /^Disclosure checklist/ });
  await d.getByRole('textbox', { name: /^Disclosure creation date/ }).fill(agencyDay(20));
  await d
    .getByRole('textbox', { name: /^Person\(s\) information disclosed to/ })
    .fill('SYN prospective adoptive parents');
  const items = d.getByRole('group', { name: 'Disclosed checklist items' }).getByRole('group');
  await expect(items).toHaveCount(20);
  for (let i = 0; i < 20; i++) await items.nth(i).getByRole('radio', { name: 'Yes' }).check();
  await d.getByRole('spinbutton', { name: 'Number of siblings' }).fill('0');
  await d
    .getByRole('textbox', { name: /list of documents pertaining to the child/ })
    .fill('SYN school report; SYN health passport');
  await d.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Adoption checklist submitted for approval successfully.')).toBeVisible();
}

/** ADP3-14…3-19: the supervisor approves from the planning page's Approval footer. */
export async function approvePlanning(sup: Page, caseNumber: string) {
  await openFromInbox(sup, 'Adoption checklist review', caseNumber);
  const footer = sup.getByRole('region', { name: 'Approval', exact: true });
  await expect(footer.getByText('Review', { exact: true })).toBeVisible();
  await footer.getByRole('button', { name: 'Approve' }).click();
  await sup
    .getByRole('dialog', { name: 'Approve the adoption planning?' })
    .getByRole('button', { name: 'Approve' })
    .click();
  await expect(sup.getByText('Adoption planning is approved successfully.')).toBeVisible();
}

/**
 * Q12 (agency settings, ON by default; not in the video): Agency adoption steps: the diligent
 * search, matching review, recruitment, the adoptive family and its home study; Confirm the adoptive
 * family, then the pre-adoptive placement in that family's home.
 */
export async function agencyMatchAndPlace(page: Page, base: string, family: string) {
  await page.goto(`${base}/adoption-planning/agency-steps`);
  const r = page.getByRole('region', { name: 'Agency adoption steps' });
  const g = r.getByRole('group', { name: 'Finding the family' });
  await g.getByRole('textbox', { name: 'Diligent relative search completed on' }).fill(agencyDay(90));
  await g.getByRole('textbox', { name: 'Matching review held on' }).fill(agencyDay(85));
  await g.getByRole('checkbox', { name: 'State adoption exchange' }).check();
  const families = g.getByRole('combobox', { name: 'Adoptive family' });
  await families.selectOption(
    (await families.locator('option').filter({ hasText: family }).getAttribute('value')) ?? '',
  );
  await g.getByRole('textbox', { name: 'Home study approved on' }).fill(agencyDay(80));
  await g.getByRole('textbox', { name: 'Family selected on' }).fill(agencyDay(75));
  await g.getByRole('button', { name: 'Save search and matching' }).click();
  const confirm = r.getByRole('button', { name: 'Confirm the adoptive family' });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  const place = r.getByRole('button', { name: 'Confirm the pre-adoptive placement' });
  await expect(place).toBeEnabled();
  await place.click();
  await expect(r.getByRole('button', { name: 'Finalise the adoption' })).toBeVisible();
}

/** Q12: after the decree, Finalise the adoption (180 days in the home, 3 visits, decree, legally free). */
export async function finaliseAdoption(page: Page, base: string) {
  await page.goto(`${base}/adoption-planning/agency-steps`);
  const r = page.getByRole('region', { name: 'Agency adoption steps' });
  const finalise = r.getByRole('button', { name: 'Finalise the adoption' });
  await expect(finalise).toBeEnabled();
  await finalise.click();
  await expect(finalise).toHaveCount(0);
}

export interface SubsidyAgreementSteps {
  readonly startDaysAgo: number;
  readonly signedDaysAgo: number;
  readonly acceptedDaysAgo: number;
  readonly family: string;
  readonly familyId: string;
}

/**
 * ADP3-23…3-30: the adoption subsidy agreement: first payment day, end at 18, Title IV-E, offered
 * and accepted, the adoptive parents from the family's provider, signature dates and the three pads,
 * "would only adopt if a subsidy is paid", placed from and by; Send for approval.
 */
export async function adoptionAgreement(page: Page, base: string, s: SubsidyAgreementSteps) {
  await page.goto(`${base}/adoption-subsidy`);
  await expect(stops(page).getByRole('tab', { name: 'Adoption subsidy' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const p = page.getByRole('tabpanel', { name: 'Subsidy agreement' });
  await expect(p.getByText(`${s.family} · Provider ID ${s.familyId}`)).toBeVisible();
  await p.getByRole('textbox', { name: /^Start date/ }).fill(agencyDay(s.startDaysAgo));
  await expect(p.getByRole('textbox', { name: /^End date/ })).not.toHaveValue('');
  await p
    .getByRole('combobox', { name: /^Assistance agreement type/ })
    .selectOption({ label: 'Title IV-E Adoption assistance agreement' });
  await p.getByRole('checkbox', { name: 'Offered adoption subsidy' }).check();
  await p.getByRole('textbox', { name: 'Offer accepted date' }).fill(agencyDay(s.acceptedDaysAgo));
  const dates = p.getByRole('group', { name: 'Original signature dates' });
  const signed = agencyDay(s.signedDaysAgo);
  await dates.getByRole('textbox', { name: /^Adoptive parent 1/ }).fill(signed);
  await dates.getByRole('textbox', { name: 'Adoptive parent 2' }).fill(signed);
  await dates.getByRole('textbox', { name: /^Agency director or designee/ }).fill(signed);
  for (const who of ['Adoptive parent 1', 'Adoptive parent 2', 'Agency director or designee'])
    await drawSignature(page, p.getByRole('img', { name: `${who} signature drawing area` }));
  await p
    .getByRole('group', { name: /^Adoptive parents say they would only be able to adopt/ })
    .getByRole('radio', { name: 'Yes' })
    .check();
  await p.getByRole('combobox', { name: 'Child placed from' }).selectOption({ label: 'Within State' });
  await p.getByRole('combobox', { name: /^Child placed by/ }).selectOption({ label: 'Title IV-E Agency' });
  await p.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText('Subsidy agreement submitted successfully.')).toBeVisible();
}

/** ADP3-31, ADP3-32: the supervisor's decision on the agreement the inbox link opens. */
export async function approveAdoptionAgreement(sup: Page, caseNumber: string) {
  await openFromInbox(sup, 'Adoption subsidy agreement review', caseNumber);
  await sup.getByRole('form', { name: 'Your decision' }).getByRole('button', { name: 'Approve' }).click();
  await expect(sup.getByText('Subsidy agreement approved successfully.')).toBeVisible();
}

/**
 * ADP3-33…3-40: Subsidy rates › + Add: the defaults (transaction today, start = agreement start, end
 * one year less a day), the monthly amount under the foster care rate (no state office approval),
 * special needs and its basis, the family's relationship; Save and send for approval.
 */
export async function adoptionRate(page: Page, base: string, startDaysAgo: number) {
  await page.goto(`${base}/adoption-subsidy/rates`);
  const r = page.getByRole('region', { name: 'Adoption subsidy rates' }).first();
  await r.getByRole('button', { name: 'Add' }).click();
  const d = page.getByRole('dialog', { name: 'Add subsidy review/rates' });
  await expect(d.getByRole('textbox', { name: 'Transaction date' })).toHaveValue(agencyDay(0));
  await expect(d.getByRole('textbox', { name: 'Start date' })).toHaveValue(agencyDay(startDaysAgo));
  await expect(d.getByRole('textbox', { name: 'End date' })).toHaveValue(agencyDay(startDaysAgo - 364));
  await d.getByRole('textbox', { name: 'Monthly payment amount' }).fill('600');
  await d.getByRole('group', { name: 'State office approval' }).getByRole('radio', { name: 'No' }).check();
  await d
    .getByRole('group', { name: 'Does the child have special needs?' })
    .getByRole('radio', { name: 'Yes' })
    .check();
  await d.getByRole('combobox').first().selectOption('age');
  await d
    .getByRole('textbox', { name: "Adoptive family's relationship to the child" })
    .fill('SYN non-relative adoptive parents');
  await d.getByRole('textbox', { name: 'Note' }).fill('SYN: adoption assistance rate.');
  await d.getByRole('button', { name: 'Save and send for approval' }).click();
  await expect(page.getByText('Rate submitted for supervisor approval.').first()).toBeVisible();
  const row = r.getByRole('table', { name: 'Adoption subsidy rates' }).getByRole('row').nth(1);
  await expect(row).toContainText('$600.00');
  // Q9: daily rate = monthly × 12 / 365.
  await expect(row).toContainText('$19.73');
  await expect(row).toContainText('Review');
}

/**
 * ADP4-23…4-27: + Add break link: the prerequisites ticked from the records, the associated court
 * order date; Submit for approval.
 */
export async function breakTheLink(page: Page, base: string, family: string, orderDaysAgo: number) {
  await page.goto(`${base}/break-the-link`);
  await page.getByRole('button', { name: 'Add break link' }).click();
  const form = page.getByRole('dialog', { name: 'Add break link' });
  for (const item of [
    /Child is legally free/,
    /approved pre-adoptive placement and removal/,
    /agreement has been signed/,
    /Adoption has been finalized/,
  ]) {
    await expect(form.getByRole('checkbox', { name: item })).toBeChecked();
    await expect(form.getByRole('checkbox', { name: item })).toBeDisabled();
  }
  await expect(form.getByText(family).first()).toBeVisible();
  await form
    .getByRole('textbox', { name: 'Associated court order date (required)' })
    .fill(agencyDay(orderDaysAgo));
  await form.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Adoption break the link saved successfully.')).toBeVisible();
}

/** ADP4-26, ADP4-27: the supervisor reads the same facts in View and approves. */
export async function approveBreakTheLink(sup: Page, base: string) {
  await sup.goto(`${base}/break-the-link`);
  await sup.getByRole('button', { name: 'View break link' }).click();
  const view = sup.getByRole('dialog', { name: 'View break link' });
  await expect(view.getByText('Child removal start date')).toBeVisible();
  await view.getByRole('button', { name: 'Approve' }).click();
  await expect(sup.getByText('Break the link is approved successfully.')).toBeVisible();
}

/**
 * ADP4-29…4-34 (Q2): Create the adoption case: the worker chooses the worker in Route case,
 * confirms; the adoption case number shows with its link. Returns the adoption case's URL.
 */
export async function createAdoptionCase(page: Page, base: string, worker: string): Promise<string> {
  await page.goto(`${base}/break-the-link`);
  await expect(page.getByRole('cell', { name: 'Approved', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Create the adoption case' }).click();
  const route = page.getByRole('dialog', { name: 'Route case' });
  await expect(route.getByRole('textbox', { name: 'Family name (required)' })).not.toHaveValue('');
  await route.getByRole('radio', { name: worker, exact: true }).check();
  await route.getByRole('button', { name: 'Assign' }).click();
  const confirm = page.getByRole('dialog', { name: 'Create the adoption case?' });
  await expect(confirm.getByText(/a new client will be created/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Yes, create it' }).click();
  await expect(page.getByRole('status').filter({ hasText: /Adoption case: / })).toBeVisible();
  const link = page.getByRole('link', { name: 'Open the adoption case' });
  return (await link.getAttribute('href')) ?? '';
}
