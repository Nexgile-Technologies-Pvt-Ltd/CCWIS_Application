import { type Browser, expect, type Page, test } from '@playwright/test';
import { agencyDay, approveOne, caseTab, isoDay, localInput, removalTab, signIn } from './live-session';
import { pickWorker } from './pick';
import { pickSection } from '../e2e/sub-sections';

/**
 * Increment 232: the out-of-home walk's steps after the placement (OOH-26 to OOH-49): the hospital
 * living arrangement (229, 230), the permanency plan (235), the social history (247), the visitation
 * plan and vendor service log (237), the case plan (239), the youth transition plan (240) and the
 * service plan statuses (236). Synthetic data only.
 */

export interface Hospitalization {
  readonly type: string;
  readonly hospital: string;
  readonly hoursAgo: number;
  readonly erVisit: boolean;
  readonly overstay: boolean;
}

/**
 * B7 (OOH-50, OOH-51): + Add › Create a Living Arrangement for the ticked child, a hospital type with
 * the hospital's name, phone, ER visit, reason and overstay, then the luggage question and Send.
 * Returns the page's message (or the refusal) for the caller to check.
 */
export async function sendHospitalization(
  page: Page,
  caseUrl: string,
  child: string,
  h: Hospitalization,
): Promise<void> {
  await removalTab(page, caseUrl, 'Placement');
  const cards = page.getByRole('group', { name: 'Children on this case: tick the children, then Add' });
  await cards.getByRole('checkbox', { name: child, exact: true }).check();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: /^Add for / });
  await chooser.getByRole('radio', { name: 'Create a Living Arrangement for the child/children' }).check();
  await chooser.getByRole('button', { name: 'Continue' }).click();
  const form = page.getByRole('group', { name: 'Create a living arrangement' });
  await expect(form.locator('#la-child')).toHaveValue(/.+/);
  await form.locator('#la-type').selectOption(h.type);
  const start = localInput(h.hoursAgo);
  await form.getByLabel(/^Start Date/).fill(start.slice(0, 10));
  await form.getByLabel(/^Start Time/).fill(start.slice(11, 16));
  const stay = form.getByRole('group', { name: 'Hospitalization' });
  await stay.getByLabel(/^Name of the Hospital/).fill(h.hospital);
  await stay.getByLabel('Hospital Phone Number').fill('555-010-0100');
  if (h.erVisit) {
    await stay.getByLabel('ER visit', { exact: true }).selectOption('yes');
    await stay.getByLabel(/^ER Visit Start Date and Time/).fill(start);
  }
  await stay.getByLabel(/^Reason for Hospitalization/).selectOption('allergic-reaction');
  const overstay = stay.getByRole('group', { name: /^Overstay/ });
  await overstay.getByLabel(h.overstay ? 'Yes' : 'No', { exact: true }).check();
  if (h.overstay) await stay.getByLabel(/^Reason for Overstay/).selectOption('no-placement');
  await form
    .getByRole('group', { name: /^Did the child have luggage at the time of their living arrangement/ })
    .getByLabel('Yes', { exact: true })
    .check();
  await form.getByRole('button', { name: 'Send the living arrangement for approval' }).click();
}

/** B10 (OOH-35, OOH-36): Add Permanency Plan, the ten questions, Submit; the supervisor approves. */
export async function permanencyPlan(
  browser: Browser,
  page: Page,
  caseUrl: string,
  caseNumber: string,
  child: string,
): Promise<void> {
  await caseTab(page, caseUrl, 'Permanency');
  await page.getByRole('button', { name: 'Add Permanency Plan' }).click();
  const add = page.getByRole('group', { name: 'Add Permanency Plan' });
  await add.getByLabel(/^Child/).selectOption({ label: child });
  await add.getByLabel(/^Primary Permanency Plan/).selectOption('reunification');
  await add.getByLabel(/^Concurrent Permanency Plan/).selectOption('adoption');
  await add.getByLabel(/^Parent 1 Name/).selectOption({ index: 1 });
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
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Permanency plan sent to your supervisor.')).toBeVisible();
  // Increment 265 (GAP1-6): the inline confirmation that the supervisor has the plan.
  await expect(page.getByText(/is with your supervisor for review\./)).toBeVisible();
  await approveOne(await signIn(browser, 'syn.supervisor'), 'Permanency plan v1', caseNumber);
  // Increment 265 (Q4, ADP1-12): the review is due 180 days after the removal; the concurrent
  // adoption goal lets the current plan proceed into adoption planning; the rail shows the plan.
  await caseTab(page, caseUrl, 'Permanency');
  const grid = page.getByRole('table', { name: /Permanency plans/ });
  const row = grid.getByRole('row').filter({ hasText: child }).first();
  await expect(row.getByRole('cell').nth(6)).toHaveText(/\d/);
  await expect(row.getByRole('button', { name: /^Proceed to adoption planning/ })).toBeVisible();
  await expect(page.getByRole('region', { name: `Permanency: ${child}` })).toContainText('Time in care');
}

/**
 * B11 (OOH-37, increment 247): the three narratives per child, then SAVE; no approval. The tab is
 * shown only where the case type lists it (today the ROH case types), so the walk notes its absence.
 */
export async function socialHistory(page: Page, caseUrl: string, child: string): Promise<void> {
  await page.goto(caseUrl);
  const tab = page.getByRole('tab', { name: 'Social history', exact: true });
  if (!(await tab.count())) {
    test.info().annotations.push({
      type: 'gap',
      description: 'The Social history tab is not on this case type (casework.case-config tabs).',
    });
    return;
  }
  await tab.click();
  await page
    .getByLabel(/^Child/)
    .first()
    .selectOption({ label: child });
  const menu = page.getByRole('tablist', { name: 'Social history sections' });
  for (const [section, id] of [
    ['Necessitate Placement', '#sh-placement'],
    ['Family History', '#sh-familyHistory'],
    ['Description of Child on entry', '#sh-childDescription'],
  ] as const) {
    await pickSection(menu, 'tab', { name: section });
    await page.locator(id).fill(`SYN: ${section.toLowerCase()} for the walk.`);
  }
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(`Social history of ${child} saved.`)).toBeVisible();
}

/** B12 (OOH-39, increment 237): the visitation plan on the Service plan tab. */
export async function visitationPlan(page: Page, caseUrl: string, child: string): Promise<void> {
  await caseTab(page, caseUrl, 'Service plan');
  // The grid is the "Visitation plans" region; the button and form sit beside it.
  await page.getByRole('button', { name: 'Add visitation plan' }).click();
  const form = page.getByRole('form', { name: 'Add visitation plan' });
  await form.locator('#vp-child').selectOption({ label: child });
  await form.getByLabel(/^Established Date/).fill(agencyDay(0));
  await form.getByRole('group', { name: 'Person Involved' }).getByRole('checkbox').first().check();
  await form.getByLabel('Court Ordered?', { exact: true }).selectOption('yes');
  await form.getByRole('group', { name: 'Conditions' }).getByLabel('Supervised', { exact: true }).check();
  await form.getByLabel(/^Frequency/).selectOption('weekly');
  await form.getByLabel('Visit Duration', { exact: true }).selectOption('one-hour');
  await form.getByRole('group', { name: 'Location' }).getByLabel('Agency office').check();
  await form.getByLabel('Child Transportation', { exact: true }).selectOption('agency');
  await form.getByLabel('Visitor Transportation', { exact: true }).selectOption('parent');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Visitation plan added successfully').first()).toBeVisible();
}

/** OOH-41 (increment 237): a vendor service: search the provider, Select, the program, the dates, Save. */
export async function vendorServiceLog(
  page: Page,
  caseUrl: string,
  child: string,
  provider: string,
): Promise<void> {
  await caseTab(page, caseUrl, 'Service log');
  // The "Service log" region is only the grid; the Services choice and New service sit above it.
  await page.getByRole('group', { name: 'Services' }).getByLabel('Vendor services (paid)').check();
  await page.getByRole('button', { name: 'New service' }).click();
  const search = page.getByRole('group', { name: 'Search provider' });
  await search.getByLabel('Provider name').fill(provider);
  await search.getByRole('button', { name: 'Search' }).click();
  await page
    .getByRole('button', { name: `Select ${provider}` })
    .first()
    .click();
  // "Selected provider:" is a <strong>; the name follows it in the same paragraph.
  await expect(page.locator('p', { has: page.getByText('Selected provider:') })).toContainText(provider);
  await page.locator('#sl-type').selectOption('counseling');
  // The child's open program assignment (Out of Home) is the Client Sub Program Name.
  await pickWorker(page.locator('#sl-prog'), child);
  await page.getByLabel(/^Frequency/).fill('Weekly');
  await page.getByLabel(/^Duration/).fill('One hour');
  await page.getByLabel(/^Estimated Begin Date/).fill(isoDay(1));
  await page.getByLabel(/^Estimated End Date/).fill(isoDay(60));
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Service added.').first()).toBeVisible();
}

/** OOH-45, OOH-46 (increment 239): a 0–60 day case plan version, the ten questions, Save, send; approved. */
export async function casePlan(
  browser: Browser,
  page: Page,
  caseUrl: string,
  caseNumber: string,
  child: string,
): Promise<void> {
  await caseTab(page, caseUrl, 'Case plan');
  await page.locator('#cp-child').selectOption({ label: child });
  await page.getByRole('button', { name: 'Create case plan version' }).click();
  const create = page.getByRole('group', { name: 'Create case plan version' });
  await expect(create.getByLabel(/^Time frame/)).toHaveValue('0-60-days');
  await create.getByRole('button', { name: 'Create', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Create case plan version' })
    .getByRole('button', { name: 'Yes, create' })
    .click();
  await expect(page.getByText('Case plan version created as a Draft.').first()).toBeVisible();
  await pickSection(page.getByRole('tablist', { name: 'Case plan sections' }), 'tab', {
    name: 'Case Plan Questions',
  });
  const answers = page.locator('textarea[id^="cp-q"]');
  await expect(answers).toHaveCount(10);
  for (let i = 0; i < 10; i++) await answers.nth(i).fill(`SYN: case plan answer ${i + 1}.`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Case plan saved.').first()).toBeVisible();
  await page.getByRole('button', { name: 'Send for supervisor approval' }).click();
  await expect(page.getByText('Case plan sent for supervisor approval.').first()).toBeVisible();
  await approveOne(await signIn(browser, 'syn.supervisor'), 'Case plan v1', caseNumber);
}

/**
 * OOH-47 to OOH-49 (increment 240): for a youth 14 or over, + Youth Transition Plan, the period,
 * Create and confirm; the SUMMARY section saved. A younger child is told the age rule.
 */
export async function youthTransitionPlan(
  page: Page,
  caseUrl: string,
  youth: string,
  younger: string,
): Promise<void> {
  await caseTab(page, caseUrl, 'Service log');
  const ytp = page.getByRole('region', { name: 'Youth Transition Plan' });
  const who = ytp.getByLabel(/^Youth/);
  await pickWorker(who, younger);
  await expect(ytp.getByText(/A youth transition plan is for youth 14 and over/)).toBeVisible();
  await pickWorker(who, youth);
  await ytp.getByRole('button', { name: '+Youth Transition Plan' }).click();
  await expect(
    ytp.getByRole('group', { name: 'Youth Transition Plan Version Generation Filters' }),
  ).toBeVisible();
  await ytp.getByRole('button', { name: 'Create', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Create youth transition plan' })
    .getByRole('button', { name: 'Yes, create' })
    .click();
  await expect(ytp.getByText('YTP created successfully').first()).toBeVisible();
  await pickSection(ytp.getByRole('tablist', { name: 'Youth transition plan sections' }), 'tab', {
    name: 'SUMMARY',
  });
  const panel = ytp.getByRole('tabpanel');
  await panel
    .getByRole('textbox', { name: /^YOUTH'S DREAMS\/PASSIONS & GOALS/ })
    .fill('SYN: to study nursing and live near my sister.');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(ytp.getByText('Summary details entered successfully').first()).toBeVisible();
}

/**
 * B12 (OOH-38, OOH-40; increment 236): ADD SERVICE PLAN, a goal, objective and action each with a
 * Status (In Progress), the paper plane to the supervisor, who approves the version.
 */
export async function servicePlan(
  browser: Browser,
  page: Page,
  caseUrl: string,
  caseNumber: string,
  family: string,
  children: readonly string[],
  parent: string,
): Promise<void> {
  const child = children[0]!;
  const others = children;
  await caseTab(page, caseUrl, 'Service plan');
  await page.getByRole('button', { name: 'Add service plan' }).click();
  await page.getByLabel(/^Service Plan Name/).fill(`${family} Family Service Plan`);
  await page
    .getByLabel(/^Start Date/)
    .first()
    .fill(isoDay(0));
  await page
    .getByLabel(/^End Date/)
    .first()
    .fill(isoDay(180));
  await page
    .getByRole('group', { name: /^Persons Benefiting/ })
    .getByLabel(child)
    .check();
  await page.getByRole('button', { name: 'Save', exact: true }).first().click();
  await expect(page.getByText('Service plan created successfully.')).toBeVisible();
  await page
    .getByLabel(/^Select the goal/)
    .selectOption({ label: 'Youth physical and mental health needs are met' });
  await page.locator('#ng-st').selectOption('in-progress');
  await page.getByRole('button', { name: 'Save goal' }).click();
  await expect(page.getByText('Goal added.')).toBeVisible();
  await page.getByRole('button', { name: /^Add objective/ }).click();
  const objective = page.getByRole('group', { name: /^New objective under/ });
  await objective.getByLabel(/^Objective/).fill('SYN: the child settles into the foster home');
  await objective.getByLabel(/^Status/).selectOption('in-progress');
  await objective.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByText('Objective added.')).toBeVisible();
  const action = page.getByRole('group', { name: /^New action under/ });
  await action.getByLabel(/^Action Name/).fill('SYN: weekly supervised visits with the parent');
  await action.getByLabel(/^Person Responsible/).selectOption({ label: parent });
  await action.getByLabel(/^Start Date/).fill(isoDay(0));
  await action.getByLabel(/^End Date/).fill(isoDay(90));
  await action.getByLabel(/^Status/).selectOption('in-progress');
  await action
    .getByRole('group', { name: /^Persons Benefiting/ })
    .getByLabel(child)
    .check();
  await action.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByText('Action is created successfully')).toBeVisible();
  // The submit guard "Candidacy determination for every child still at home" (rfs.service-plan v2);
  // a child in out-of-home care needs none (OOH-38, video 15b), so only the children at home are filled.
  await expect(page.getByRole('table', { name: 'Candidacy of each child' })).toBeVisible();
  for (const who of others)
    if (await page.getByLabel(`Determination for ${who}`, { exact: true }).count())
      await saveCandidacy(page, who);
  await page.getByRole('button', { name: /^Send SPLAN- .* to supervisor$/ }).click();
  const send = page.getByRole('dialog', { name: 'Send to supervisor' });
  await send.getByRole('radio').first().check();
  await send.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Service plan sent to your supervisor.')).toBeVisible();
  await approveOne(await signIn(browser, 'syn.supervisor'), 'Service plan v1', caseNumber);
}

/** B12 candidacy grid (increment 236): one child's determination, criteria, EBP, eligibility, Save. */
async function saveCandidacy(page: Page, who: string): Promise<void> {
  await page.getByLabel(`Determination for ${who}`, { exact: true }).selectOption('yes');
  await page
    .getByRole('group', { name: `Candidacy Determination Criteria for ${who}` })
    .getByLabel('Prior Child Welfare Experience')
    .check();
  await page.getByLabel(`EBP Referral Made? for ${who}`, { exact: true }).selectOption('no');
  await page
    .getByRole('group', { name: new RegExp(`^Eligibility .*for ${who}$`) })
    .getByRole('radio')
    .first()
    .check();
  const on = page.getByLabel(new RegExp(`^Date of Eligibility .*for ${who}$`));
  if (!(await on.inputValue())) await on.fill(isoDay(0));
  await page.getByRole('button', { name: `Save candidacy for ${who}` }).click();
  await expect(page.getByText('Candidacy saved.').first()).toBeVisible();
}
