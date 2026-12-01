import { type Browser, expect, type Page } from '@playwright/test';
import { agencyDay, approveOne, caseTab, isoDay, signIn } from './live-session';
import { FIXES_STACKED } from './ooh-plans-setup';
import { pickSection } from '../e2e/sub-sections';

/**
 * Demo validation of video 15 (second half): the ongoing work for a placed child, start to finish,
 * asserting every approval and every record the system creates by itself. B10 permanency plan, B11
 * social history, B12 service plan (candidacy, goals, visitation plan, approval, new version), B13
 * service log and purchase authorization (both routing chains), and the case plan (OOH-45, OOH-46).
 * The youth transition plan is in ooh-ytp-steps.ts. Synthetic data only.
 */
export interface PlansCase {
  readonly caseUrl: string;
  readonly caseNumber: string;
  readonly youth: string;
  readonly younger: string;
  readonly parent: string;
  readonly family: string;
}

const sup = (browser: Browser) => signIn(browser, 'syn.supervisor');

/**
 * B10 (OOH-34 to OOH-36): Add Permanency Plan with the Removal Date read from the removal, SAVE, the
 * ten questions each with "Explanation required", SUBMIT; the supervisor approves "Permanency plan
 * review"; the grid then shows Approved with a plan review due date, and the Audit Log has rows.
 */
export async function permanencyPlanFull(browser: Browser, page: Page, c: PlansCase): Promise<void> {
  await caseTab(page, c.caseUrl, 'Permanency');
  await page.getByRole('button', { name: 'Add Permanency Plan' }).click();
  const add = page.getByRole('group', { name: 'Add Permanency Plan' });
  await add.getByLabel(/^Child/).selectOption({ label: c.youth });
  if (FIXES_STACKED) await expect(add.getByLabel('Removal Date')).toHaveValue(/\d/);
  await add.getByLabel(/^Primary Permanency Plan/).selectOption('reunification');
  await add.getByLabel(/^Concurrent Permanency Plan/).selectOption('adoption');
  await add.getByLabel(/^Parent 1 Name/).selectOption({ label: c.parent });
  await add
    .getByLabel(/^Comments/)
    .first()
    .fill('SYN: the parent engages with services.');
  await add.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Permanency plan saved.')).toBeVisible();
  // The grid row: Draft, with the plan established date.
  const grid = page.getByRole('table', { name: /Permanency plans/ });
  const row = grid.getByRole('row').filter({ hasText: c.youth }).first();
  await expect(row).toContainText('Draft');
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
  await expect(row).toContainText(/Waiting|Submitted|supervisor/i);
  // OOH-36: the supervisor's "Permanency plan review" in Cases pending approval.
  const s = await sup(browser);
  await approveOne(s, 'Permanency plan v1', c.caseNumber);
  await caseTab(page, c.caseUrl, 'Permanency');
  // The approved version is the child's "Current plan".
  await expect(row).toContainText(/Current plan|Approved/);
  // The system started the 6-monthly review: Plan review due date and Plan review status are filled.
  await expect(row.getByRole('cell').nth(6)).toHaveText(/\d/);
  await expect(row.getByRole('cell').nth(7)).not.toHaveText(/^\s*$/);
  await page.locator('summary', { hasText: 'Audit log' }).first().click();
  await expect(
    page.getByRole('region', { name: 'Audit log of the permanency plans' }).getByRole('row').nth(1),
  ).toBeVisible();
}

/**
 * B11 (OOH-37): one social history per child: the three required narratives, SAVE, no approval;
 * +HISTORY opens Select Record with the saved version as Current. The tab belongs to the case once a
 * child is removed (this branch's fix), so before the fixes are stacked the step is skipped.
 */
export async function socialHistoryFull(page: Page, c: PlansCase): Promise<boolean> {
  await page.goto(c.caseUrl);
  const tab = page.getByRole('tab', { name: 'Social history', exact: true });
  if (!FIXES_STACKED && !(await tab.count())) return false;
  await expect(tab).toBeVisible();
  await tab.click();
  await page.locator('#sh-child').selectOption({ label: c.youth });
  const menu = page.getByRole('tablist', { name: 'Social history sections' });
  for (const [section, id] of [
    ['Necessitate Placement', '#sh-placement'],
    ['Family History', '#sh-familyHistory'],
    ['Description of Child on entry', '#sh-childDescription'],
  ] as const) {
    await pickSection(menu, 'tab', { name: section });
    await page.locator(id).fill(`SYN: ${section.toLowerCase()} of ${c.youth} for the walk.`);
  }
  await pickSection(menu, 'tab', { name: 'Details' });
  await expect(page.getByText('School Attended at Time of Placement')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(`Social history of ${c.youth} saved.`)).toBeVisible();
  await page
    .getByRole('button', { name: /History/ })
    .first()
    .click();
  const select = page.getByRole('dialog', { name: 'Select Record' });
  await expect(select.getByRole('row').filter({ hasText: 'Current' })).toHaveCount(1);
  await select.getByRole('button', { name: /^Open/ }).first().click();
  // The opened record keeps the section the worker was on (Details); open the first one.
  await pickSection(menu, 'tab', { name: 'Necessitate Placement' });
  await expect(page.locator('#sh-placement')).toHaveValue(/necessitate placement/);
  return true;
}

/** B12 candidacy grid: one child's determination, criteria, EBP, eligibility, Save. */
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

/**
 * B12 (OOH-38, OOH-40): ADD SERVICE PLAN (name, dates, persons benefiting) creates the Draft version;
 * candidacy for the child still at home only; a goal, objective and action each with a Status and
 * the toast "Action is created successfully"; the paper plane to a chosen supervisor; the
 * supervisor approves; then Create New Service Plan Version (filters, Restricted/UnRestricted) adds a
 * Draft version 2 beside the approved one, with the Out-of-Home document offered.
 */
export async function servicePlanFull(page: Page, c: PlansCase): Promise<void> {
  await caseTab(page, c.caseUrl, 'Service plan');
  await page.getByRole('button', { name: 'Add service plan' }).click();
  await page.getByLabel(/^Service Plan Name/).fill(`${c.family} Family Service Plan`);
  await page
    .getByLabel(/^Start Date/)
    .first()
    .fill(isoDay(0));
  await page
    .getByLabel(/^End Date/)
    .first()
    .fill(isoDay(180));
  const people = page.getByRole('group', { name: /^Persons Benefiting/ });
  await people.getByLabel(c.youth).check();
  await people.getByLabel(c.younger).check();
  await page.getByRole('button', { name: 'Save', exact: true }).first().click();
  await expect(page.getByText('Service plan created successfully.')).toBeVisible();
  const plans = page.getByRole('table', { name: 'Service plans', exact: true });
  await expect(plans.getByRole('row').filter({ hasText: `${c.family} Family Service Plan` })).toBeVisible();
  // OOH-38: candidacy is for children still at home: the placed youth is not in the grid.
  if (FIXES_STACKED) {
    await expect(page.getByLabel(`Determination for ${c.younger}`, { exact: true })).toBeVisible();
    await expect(page.getByLabel(`Determination for ${c.youth}`, { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('cd-in-care')).toContainText(c.youth);
    await saveCandidacy(page, c.younger);
  } else {
    for (const who of [c.younger, c.youth]) await saveCandidacy(page, who);
  }
  await page
    .getByLabel(/^Select the goal/)
    .selectOption({ label: 'The continuity of family relationships and connections is preserved for youth' });
  await page.locator('#ng-st').selectOption('in-progress');
  await page.getByRole('button', { name: 'Save goal' }).click();
  await expect(page.getByText('Goal added.')).toBeVisible();
  await page.getByRole('button', { name: /^Add objective/ }).click();
  const objective = page.getByRole('group', { name: /^New objective under/ });
  await objective.getByLabel(/^Objective/).fill('SYN: the youth keeps weekly contact with the family');
  await objective.getByLabel(/^Status/).selectOption('in-progress');
  await objective.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByText('Objective added.')).toBeVisible();
  const action = page.getByRole('group', { name: /^New action under/ });
  await action.getByLabel(/^Action Name/).fill('SYN: weekly supervised visits with the parent');
  await action.getByLabel(/^Person Responsible/).selectOption({ label: c.parent });
  await action.getByLabel(/^Start Date/).fill(isoDay(0));
  await action.getByLabel(/^End Date/).fill(isoDay(90));
  await action.getByLabel(/^Status/).selectOption('in-progress');
  await action
    .getByRole('group', { name: /^Persons Benefiting/ })
    .getByLabel(c.youth)
    .check();
  await action.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByText('Action is created successfully')).toBeVisible();
  const actions = page.getByRole('table', { name: /^Actions under/ });
  await expect(actions.getByRole('row').filter({ hasText: 'weekly supervised visits' })).toContainText(
    c.parent,
  );
}

/** B12 (OOH-39): the "Visitation plan needed" notice, then the plan with every field; the toast. */
export async function visitationPlanFull(page: Page, c: PlansCase): Promise<void> {
  await caseTab(page, c.caseUrl, 'Service plan');
  const needed = page.getByRole('alert').filter({ hasText: 'Visitation plan needed' });
  await expect(needed).toContainText(c.youth);
  await page.getByRole('button', { name: 'Add visitation plan' }).click();
  const form = page.getByRole('form', { name: 'Add visitation plan' });
  await form.locator('#vp-child').selectOption({ label: c.youth });
  await form.getByLabel(/^Established Date/).fill(agencyDay(0));
  await form.getByLabel(/^End Date/).fill(agencyDay(-180));
  // Person Involved is required (the server refuses a plan with nobody): Save waits for it.
  if (FIXES_STACKED) await expect(form.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await form
    .getByRole('group', { name: /^Person Involved/ })
    .getByLabel(c.parent)
    .check();
  await form.getByLabel('Court Ordered?', { exact: true }).selectOption('yes');
  await form.getByRole('group', { name: 'Conditions' }).getByLabel('Supervised', { exact: true }).check();
  await form.getByLabel('Comments', { exact: true }).fill('SYN: a worker stays in the room.');
  await form.getByLabel(/^Frequency/).selectOption('weekly');
  await form.getByLabel('Visit Duration', { exact: true }).selectOption('one-hour');
  await form.getByLabel('Explain', { exact: true }).fill('SYN: Saturday mornings.');
  await form.getByRole('group', { name: 'Location' }).getByLabel('Agency office').check();
  await form.getByLabel('Child Transportation', { exact: true }).selectOption('agency');
  await form.getByLabel('Visitor Transportation', { exact: true }).selectOption('parent');
  await form.getByLabel('Explain Visit Plan').fill('SYN: weekly supervised family time.');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Visitation plan added successfully').first()).toBeVisible();
  const grid = page.getByRole('table', { name: /Visitation plans/ });
  await expect(grid.getByRole('row').filter({ hasText: c.youth })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'Visitation plan needed' })).toHaveCount(0);
}

/** OOH-40: the paper plane with a chosen supervisor, the approval, then a new version. */
export async function sendAndVersionServicePlan(browser: Browser, page: Page, c: PlansCase): Promise<void> {
  await caseTab(page, c.caseUrl, 'Service plan');
  await expect(page.getByRole('table', { name: 'Service plans', exact: true })).toBeVisible();
  const sendButton = page.getByRole('button', { name: /^Send SPLAN- .* to supervisor$/ });
  // A resumed run (OOH_WALK_RESUME) may find the version already sent and approved.
  if (await sendButton.isVisible()) {
    await sendButton.click();
    const send = page.getByRole('dialog', { name: 'Send to supervisor' });
    // The routing grid: NAME / ZIP CODE / TYPE OF WORKER / UNIT.
    for (const h of ['Name', 'Zip code', 'Type of worker', 'Unit'])
      await expect(send.getByRole('columnheader', { name: new RegExp(`^${h}`, 'i') })).toBeVisible();
    await send.getByRole('radio').first().check();
    await send.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Service plan sent to your supervisor.')).toBeVisible();
    await approveOne(await sup(browser), 'Service plan v1', c.caseNumber);
    await caseTab(page, c.caseUrl, 'Service plan');
  }
  // The versions grid sits behind the plan card's "Service Plan Versions" toggle (aria-expanded).
  const toggle = page.getByRole('button', { name: /Service Plan Versions/ });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  const versions = page.getByRole('table', { name: 'Service Plan Versions' });
  await expect(versions).toBeVisible();
  const v1 = versions
    .getByRole('row')
    .filter({ hasText: /SPLAN-/ })
    .first();
  await expect(v1).toContainText('Approved');
  await expect(v1.getByRole('button', { name: /^Out-of-Home document of/ })).toBeVisible();
  await expect(v1.getByRole('button', { name: /^In-Home document of/ })).toBeVisible();
  // Create New Service Plan Version: the version generation filters.
  await page.getByRole('button', { name: 'Create New Service Plan Version' }).click();
  const filters = page.getByRole('form', { name: 'Version generation filters' });
  await expect(filters.getByRole('group', { name: /^Select Persons Benefiting/ })).toBeVisible();
  await filters.getByLabel('Restricted', { exact: true }).check();
  await filters.getByLabel(/^End Date/).fill(isoDay(360));
  await filters.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Service plan version created.')).toBeVisible();
  await expect(versions.getByRole('row').filter({ hasText: /SPLAN-/ })).toHaveCount(2);
  await expect(versions.getByRole('row').filter({ hasText: 'Draft' })).toContainText('Restricted');
}

/**
 * OOH-45, OOH-46: Create case plan version (0–60 days), the "pulls from the whole case record"
 * notice, the Draft; the automatic Social History and Permanency Progress sections, the numbered
 * questions with "7. List mandates of court order", the data-source info icon, Save, the paper
 * plane; the supervisor approves; the grid shows Approved with a 6-month review due date.
 */
export async function casePlanFull(browser: Browser, page: Page, c: PlansCase): Promise<void> {
  await caseTab(page, c.caseUrl, 'Case plan');
  await page.locator('#cp-child').selectOption({ label: c.youth });
  await page.getByRole('button', { name: 'Create case plan version' }).click();
  const create = page.getByRole('group', { name: 'Create case plan version' });
  await expect(create.getByLabel(/^Time frame/)).toHaveValue('0-60-days');
  await create.getByRole('button', { name: 'Create', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Create case plan version' });
  await expect(confirm.getByText(/pulls information from the whole case record/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Yes, create' }).click();
  await expect(page.getByText('Case plan version created as a Draft.').first()).toBeVisible();
  const sections = page.getByRole('tablist', { name: 'Case plan sections' });
  const panel = page.locator('#cp-panel');
  await pickSection(sections, 'tab', { name: 'Social History' });
  if (FIXES_STACKED) await expect(panel).toContainText('necessitate placement');
  await pickSection(sections, 'tab', { name: 'Permanency Progress' });
  await expect(panel).toContainText('Reunification');
  await panel
    .getByRole('button', { name: /^Data source:/ })
    .first()
    .click();
  await expect(panel.getByRole('status')).not.toHaveText('');
  await pickSection(sections, 'tab', { name: 'Case Plan Questions' });
  await expect(panel.getByText('7. List mandates of court order')).toBeVisible();
  await panel
    .getByRole('button', { name: /^Data source:/ })
    .first()
    .click();
  await expect(panel.getByRole('status')).toContainText(/user input/i);
  const answers = page.locator('textarea[id^="cp-q"]');
  await expect(answers).toHaveCount(10);
  for (let i = 0; i < 10; i++) await answers.nth(i).fill(`SYN: case plan answer ${i + 1}.`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Case plan saved.').first()).toBeVisible();
  await page.getByRole('button', { name: 'Send for supervisor approval' }).click();
  await expect(page.getByText('Case plan sent for supervisor approval.').first()).toBeVisible();
  await approveOne(await sup(browser), 'Case plan v1', c.caseNumber);
  await caseTab(page, c.caseUrl, 'Case plan');
  await page.locator('#cp-child').selectOption({ label: c.youth });
  const row = page
    .getByRole('region', { name: 'Case plan versions' })
    .getByRole('row')
    .filter({ hasText: '0–60' });
  await expect(row).toContainText('Approved');
  await expect(page.getByText(/Next case plan review due .* \(every 6 months\)/)).toBeVisible();
}
