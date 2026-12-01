import { expect, type Locator, type Page } from '@playwright/test';
import { agencyDay, caseTab, localInput, removalTab } from './live-session';

/**
 * Demo validation of the "Out of Home Services" videos, first half: the checks of getting a child
 * into care that the straight walk does not make (spec part A OOH-5, OOH-7 to OOH-15, OOH-25,
 * OOH-26, OOH-50, OOH-51 and the UI rail; spec part B, B1, B2, B5, B7). Synthetic data only.
 */

/** A day as the screens print it (e.g. "Nov 6, 2026"), `hoursAgo` back, in the browser's time zone. */
export function shownDay(hoursAgo = 0): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(
    new Date(Date.now() - hoursAgo * 3600_000),
  );
}

/** OOH-5: the worker opens the CPS case from "My IR Cases"; its Summary shows the intake narrative. */
export async function openCpsCaseFromDashboard(
  page: Page,
  investigationNumber: string,
  narrative: string,
): Promise<void> {
  // Mockups 2026-11-06: the case lists are pill buttons on the My Cases page.
  await page.goto('/app/my-cases');
  await page.getByRole('button', { name: /^My IR Cases/ }).click();
  const panel = page.getByRole('region', { name: /^My IR Cases/ });
  await panel.getByRole('searchbox', { name: 'Search Case #' }).fill(investigationNumber);
  await panel.getByRole('button', { name: 'Search My IR Cases' }).click();
  await panel.getByRole('link', { name: investigationNumber }).click();
  await page.waitForURL(/investigation\/cases\//);
  await page.getByRole('tab', { name: 'Summary' }).click();
  await expect(page.getByText(narrative).first()).toBeVisible();
  // The Household tab lists the persons; the card details (address, contact, employment) are video 10's.
  await page.getByRole('tab', { name: 'Household' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Household', exact: true })).toContainText('Inactive 3');
}

/** OOH-7 (B1): the worker's Case Connect pop-up wording and buttons, Cancel first. */
export async function expectCaseConnectRequestDialog(page: Page, investigationUrl: string): Promise<void> {
  await page.goto(investigationUrl);
  await page.getByRole('button', { name: 'Case Connect', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Service Case - Connect' });
  await expect(dialog).toContainText('This will send a request to the supervisor for approval.');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Yes, send for approval' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
}

/**
 * OOH-9, OOH-10: the worker finds the service case in the case list under their own name; the banner
 * shows the case number, the head of household and the family worker; everyone is Inactive until a
 * program assignment exists (B5 persons tabs).
 */
export async function expectNewServiceCase(
  page: Page,
  caseUrl: string,
  caseNumber: string,
  head: string,
  worker: string,
  people: number,
): Promise<void> {
  await page.goto(`/app/casework?q=${caseNumber}`);
  await expect(
    page.getByRole('row').filter({ hasText: caseNumber }).filter({ hasText: worker }).first(),
  ).toBeVisible();
  await page.goto(caseUrl);
  const banner = page.getByRole('region', { name: `Case ${caseNumber}` });
  await expect(banner.getByRole('heading', { level: 1 })).toContainText(caseNumber);
  await expect(banner.getByRole('definition').filter({ hasText: head })).toBeVisible();
  await expect(banner.getByRole('definition').filter({ hasText: worker })).toBeVisible();
  const tabs = page.getByRole('tablist', { name: 'Persons' });
  for (const t of ['Active in household', 'Active others', 'Inactive', 'Collateral', 'Quick person history'])
    await expect(tabs.getByRole('tab', { name: new RegExp(`^${t}`) })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: `Inactive ${people}` })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Active in household 0' })).toBeVisible();
}

/** B2: the Court sub-sections, the Petition Details form, the court case numbers dialog, Schedule hearing. */
export async function expectCourtFormRows(
  page: Page,
  caseUrl: string,
  children: readonly string[],
): Promise<void> {
  await caseTab(page, caseUrl, 'Court');
  for (const h of ['Petition Details', 'Hearing Details', 'Court Order', 'Legal Custody', 'TPR'])
    await expect(page.getByRole('heading', { name: h, level: 3 })).toBeVisible();
  const petition = page.getByRole('group', { name: 'Add petition details' });
  const forChild = petition.getByRole('group', { name: /^Petition for child/ });
  for (const child of children) await expect(forChild.getByRole('checkbox', { name: child })).toBeVisible();
  const type = petition.getByLabel(/^Type of petition/);
  expect((await type.locator('option').first().textContent())?.trim()).toBe('Shelter');
  await expect(type).toHaveValue('shelter');
  await expect(petition.getByLabel(/^Petition date/)).toBeVisible();
  await expect(petition.getByRole('group', { name: 'Other clients named on the petition' })).toBeVisible();
  await expect(petition.getByLabel("Child's attorney")).toBeVisible();
  await expect(petition.getByLabel('Name of the agency attorney')).toBeVisible();
  await expect(petition.getByLabel('Court petition ID')).toHaveValue('To be confirmed');
  // The court case numbers dialog: Client, Court case number, Start Date, End Date, SAVE / CLOSE.
  await page.getByRole('button', { name: /^Court case numbers/ }).click();
  const numbers = page.getByRole('dialog', { name: 'Court case numbers' });
  for (const label of [/^Client/, /^Court case number/, /^Start date/, /^End date/])
    await expect(numbers.getByLabel(label)).toBeVisible();
  await expect(numbers.getByRole('button', { name: 'Save' })).toBeVisible();
  await numbers.getByRole('button', { name: 'Close' }).click();
  // Legal Custody: the child first; the empty state until one is chosen.
  await expect(page.getByText('Please select the child to view Legal Custody Information')).toBeVisible();
}

/**
 * B2 after the court is recorded: the Petitions grid, the Hearings grid with the concluded shelter
 * care hearing and the adjudicatory hearing the update created (OOH-13), the Legal Custody grid.
 */
export async function expectCourtRecords(page: Page, caseUrl: string, child: string): Promise<void> {
  await caseTab(page, caseUrl, 'Court');
  const petitions = page.getByRole('table', { name: 'Petitions' });
  for (const c of [
    'Client name',
    'Type of petition',
    "Child's attorney",
    'Agency attorney',
    'Court petition ID',
    'Action',
  ])
    await expect(petitions.getByRole('columnheader', { name: c }).first()).toBeVisible();
  await expect(petitions.getByRole('row').filter({ hasText: child })).toContainText('Shelter');
  const hearings = page.getByRole('table', { name: 'Hearings' });
  for (const c of [
    'Court petition ID',
    'Hearing clients',
    'Scheduled hearing type',
    'Hearing date and time',
    'Hearing status',
    'Hearing notes',
    'Action',
  ])
    await expect(hearings.getByRole('columnheader', { name: c }).first()).toBeVisible();
  const ofChild = hearings.getByRole('row').filter({ hasText: child });
  await expect(ofChild.filter({ hasText: 'Shelter care' })).toContainText('Concluded');
  // OOH-13: "Is there another court hearing scheduled?" Yes created the next hearing.
  await expect(ofChild.filter({ hasText: 'Adjudicatory' })).toContainText('Scheduled');
  await page.getByLabel('Child', { exact: true }).selectOption({ label: child });
  const custody = page.getByRole('table', { name: 'Legal custody' });
  for (const c of [
    'Investigation/Case ID',
    'Legal custody',
    'Legal custodian',
    'Child name',
    'Begin date',
    'End date',
  ])
    await expect(custody.getByRole('columnheader', { name: c }).first()).toBeVisible();
  await expect(custody.getByRole('row').filter({ hasText: 'Shelter care order to agency' })).toContainText(
    'Current',
  );
}

/** OOH-15: the shelter care custody is ended (Edit, End date, Update) and "Committed to the agency" added. */
export async function endShelterCustodyAndCommit(page: Page, caseUrl: string, child: string): Promise<void> {
  await caseTab(page, caseUrl, 'Court');
  await page.getByLabel('Child', { exact: true }).selectOption({ label: child });
  await page.getByRole('button', { name: new RegExp(`^Edit legal custody of ${child},`) }).click();
  const edit = page.getByRole('group', { name: /^Edit legal custody of/ });
  await edit.getByLabel(/^End date/).fill(agencyDay(1));
  await edit.getByRole('button', { name: 'Update', exact: true }).click();
  await expect(page.getByText('Court - Legal custody saved successfully').first()).toBeVisible();
  await page.getByRole('button', { name: 'Add legal custody' }).click();
  const add = page.getByRole('group', { name: /^Add legal custody of/ });
  await add.getByLabel(/^Legal custody/).selectOption('committed-agency');
  await add.getByLabel(/^Begin date/).fill(agencyDay(0));
  await add.getByRole('button', { name: 'Add information' }).click();
  await expect(page.getByText('Court - Legal custody saved successfully').first()).toBeVisible();
  const custody = page.getByRole('table', { name: 'Legal custody' });
  await expect(
    custody.getByRole('row').filter({ hasText: 'Shelter care order to agency' }),
  ).not.toContainText('Current');
  await expect(custody.getByRole('row').filter({ hasText: 'Committed to the agency' })).toContainText(
    'Current',
  );
}

/**
 * OOH-25 (B5): after the approval the children are Active in household with an Out of Home
 * assignment that starts on the removal date and cannot be added by hand; the parent is still
 * Inactive; the B5 grid columns and buttons.
 */
export async function expectProgramsAfterRemoval(
  page: Page,
  caseUrl: string,
  children: readonly string[],
  parent: string,
  removalDay: string,
): Promise<void> {
  await caseTab(page, caseUrl, 'Overview');
  const tabs = page.getByRole('tablist', { name: 'Persons' });
  await expect(tabs.getByRole('tab', { name: `Active in household ${children.length}` })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Inactive 1' })).toBeVisible();
  const grid = page.getByRole('table', { name: 'Program assignments' });
  for (const c of [
    'CPS/Case ID',
    'Primary program area',
    'Sub program area',
    'Start date',
    'End date',
    'Reason for end',
    'Updated by',
    'Action',
  ])
    await expect(grid.getByRole('columnheader', { name: c })).toBeVisible();
  for (const child of children) {
    const row = grid.getByRole('row').filter({ hasText: child });
    await expect(row).toContainText('Out of Home');
    await expect(row).toContainText(removalDay);
  }
  await expect(grid.getByRole('row').filter({ hasText: parent })).toHaveCount(0);
  for (const b of ['Move', 'Move history', 'Add assignment'])
    await expect(page.getByRole('button', { name: b, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add assignment', exact: true }).click();
  const add = page.getByRole('dialog', { name: 'Add assignment' });
  await add.getByLabel(/^Person/).selectOption({ label: children[0]! });
  await add.getByRole('button', { name: 'Next' }).click();
  // B5: the child's open Out of Home assignment raises the Program Assignment Alert first.
  const alert = page.getByRole('dialog', { name: 'Program Assignment Alert' });
  await expect(alert).toContainText(
    'There is an already existing Program Assignment that has not ended. Would you like to continue to add Program Assignment?',
  );
  await expect(alert.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await alert.getByRole('button', { name: 'Continue' }).click();
  await expect(add.getByLabel(/^Program Area/)).toBeVisible();
  const areas = (
    await add
      .getByLabel(/^Program Area/)
      .locator('option')
      .allTextContents()
  ).map((t) => t.trim());
  expect(areas).not.toContain('Out of Home');
  expect(areas).toContain('Auxiliary services');
  await add.getByLabel(/^Program Area/).selectOption('auxiliary-services');
  await expect(add.getByLabel(/^Program Sub Area/)).toBeVisible();
  await add.getByLabel(/^Start Date/).fill('');
  await add.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(add.getByText('Please select Start Date.')).toBeVisible();
  await add.getByRole('button', { name: 'Previous' }).click();
  await expect(alert).toBeVisible();
  await alert.getByRole('button', { name: 'Cancel' }).click();
  await expect(add).toBeHidden();
}

/** OOH-25: the parent's Auxiliary services assignment was the B5 alert, then Save: now Active in household. */
export async function expectParentActive(
  page: Page,
  caseUrl: string,
  parent: string,
  people: number,
): Promise<void> {
  await caseTab(page, caseUrl, 'Overview');
  const tabs = page.getByRole('tablist', { name: 'Persons' });
  await expect(tabs.getByRole('tab', { name: `Active in household ${people}` })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Inactive 0' })).toBeVisible();
  await expect(
    page.getByRole('table', { name: 'Program assignments' }).getByRole('row').filter({ hasText: parent }),
  ).toContainText('Parent or guardian of a child in out-of-home placement');
}

/** The right rail's out-of-home KPIs, next steps and timeline (spec part A, UI). */
export async function expectOohRail(
  page: Page,
  caseUrl: string,
  child: string,
  provider: string,
  legalStatus: string,
): Promise<void> {
  await page.goto(caseUrl);
  const care = page.getByRole('region', { name: 'Out-of-home care' });
  await care.getByRole('group', { name: 'Child in care' }).getByRole('button', { name: child }).click();
  const figures = care.getByRole('list', { name: `Out-of-home figures for ${child}` });
  await expect(figures.getByRole('button', { name: /^Days in care \d+/ })).toBeVisible();
  await expect(figures.getByRole('button', { name: /^Current placement/ })).toContainText(provider);
  await expect(figures.getByRole('button', { name: /^Legal status/ })).toContainText(legalStatus);
  await expect(figures.getByRole('button', { name: /^Next hearing/ })).toContainText('Adjudicatory');
  await expect(figures.getByRole('button', { name: /^Next due/ })).toBeVisible();
  const next = page.getByRole('region', { name: 'Next steps' });
  await expect(next.getByRole('button', { name: 'Court order upload' })).toBeVisible();
  await expect(next.getByRole('button', { name: 'Transportation plan' })).toBeVisible();
  const timeline = page.getByRole('region', { name: 'Out-of-home timeline' });
  await expect(timeline).toContainText('Removed from home');
  await expect(timeline).toContainText(provider);
  // Placement, legal custody and court events (the newest six; older ones behind "Show … earlier").
  await expect(timeline).toContainText('Adjudicatory');
}

export interface ArrangementSteps {
  readonly child: string;
  readonly type: string;
  readonly hoursAgo: number;
  readonly caregiver?: string;
  readonly relationship?: string;
}

/**
 * B7 / OOH-50: a living arrangement (no removal needed): Type, Start Date and Time, the caregiver
 * and address, the luggage questions, then approval. Returns the form's refusal alert, if any.
 */
export async function sendLivingArrangement(
  page: Page,
  caseUrl: string,
  s: ArrangementSteps,
): Promise<Locator> {
  await removalTab(page, caseUrl, 'Placement');
  const cards = page.getByRole('group', { name: 'Children on this case: tick the children, then Add' });
  await cards.getByRole('checkbox', { name: s.child, exact: true }).check();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: /^Add for / });
  await chooser.getByRole('radio', { name: 'Create a Living Arrangement for the child/children' }).check();
  await chooser.getByRole('button', { name: 'Continue' }).click();
  const form = page.getByRole('group', { name: 'Create a living arrangement' });
  await expect(form.locator('#la-child')).toHaveValue(/.+/);
  const types = (await form.locator('#la-type option').allTextContents()).map((t) => t.trim());
  expect(types).toEqual(
    expect.arrayContaining([
      "Father's Home",
      "Mother's Home",
      'College',
      'Relative / Fictive Kin Home',
      'Juvenile services funded facility/not detention',
      'Summer camp',
      'ER Medical',
      'ER Psychiatric',
      'Inpatient Medical Care',
      'Inpatient Psychiatric Hospital',
    ]),
  );
  await form.locator('#la-type').selectOption(s.type);
  const start = localInput(s.hoursAgo);
  await form.getByLabel(/^Start Date/).fill(start.slice(0, 10));
  await form.getByLabel(/^Start Time/).fill(start.slice(11, 16));
  if (s.caregiver)
    await form.getByLabel('Primary caregiver', { exact: true }).selectOption({ label: s.caregiver });
  if (s.relationship) await form.getByLabel('Relationship to child').selectOption(s.relationship);
  await form.getByLabel('Address line 1').fill('2 SYN Lane');
  await form.getByLabel('City').fill('SYN Town');
  await form.getByLabel(/^State \(two letters\)/).fill('MN');
  await form.getByLabel(/^County/).fill('Demo');
  await form.getByLabel(/^Zip code/).fill('55001');
  const luggage = form.getByRole('group', {
    name: /^Did the child have luggage at the time of their living arrangement/,
  });
  const followUp = form.getByRole('group', { name: /^Was new luggage purchased/ });
  await luggage.getByLabel('No', { exact: true }).check();
  await expect(followUp).toBeVisible();
  await followUp.getByLabel('Yes', { exact: true }).check();
  await form.getByRole('button', { name: 'Send the living arrangement for approval' }).click();
  await expect(page.getByText(/sent for approval\.|That did not work/).first()).toBeVisible();
  return page.getByRole('alert').filter({ hasText: 'That did not work' });
}

/** Approves every living arrangement of the case waiting in the queue (increment 249 decision dialog). */
export async function approveLivingArrangements(sup: Page, caseNumber: string, count: number): Promise<void> {
  await sup.goto('/app/work/approvals');
  await sup.getByRole('searchbox', { name: 'Search Approvals' }).fill(caseNumber);
  const button = sup.getByRole('button', {
    name: new RegExp(`^Approve Living arrangement · ${caseNumber}$`),
  });
  await expect(button).toHaveCount(count);
  for (let left = count; left > 0; left--) {
    await button.first().click();
    await sup
      .getByRole('dialog', { name: 'Please confirm decision : Approved' })
      .getByRole('button', { name: 'Approve', exact: true })
      .click();
    await expect(button).toHaveCount(left - 1);
  }
}

/** B7 Health Passport: the child's placement, Provided Yes and the date; the grid row. */
export async function recordHealthPassport(
  page: Page,
  caseUrl: string,
  child: string,
  provider: string,
): Promise<void> {
  await removalTab(page, caseUrl, 'Placement');
  const form = page.getByRole('group', { name: 'Record the health passport' });
  await form.getByLabel(/^Child/).selectOption({ label: child });
  const subject = form.getByLabel(/^Select Child's placement\/living arrangement/);
  await expect(subject.locator('option').filter({ hasText: provider })).toHaveCount(1);
  await subject.selectOption({
    label: (await subject.locator('option').filter({ hasText: provider }).textContent()) ?? '',
  });
  await form
    .getByRole('group', { name: /^Health Passport Provided to Child's Caregiver\?/ })
    .getByLabel('Yes', { exact: true })
    .check();
  await form.getByLabel(/^Date/).fill(agencyDay(0));
  await form.getByRole('button', { name: 'Save the health passport' }).click();
  await expect(page.getByText('Health passport saved.').first()).toBeVisible();
  const grid = page.getByRole('table', { name: 'Health passports' });
  for (const c of ["Child's placement", 'Provided?', 'Date'])
    await expect(grid.getByRole('columnheader', { name: c })).toBeVisible();
  await expect(grid.getByRole('row').filter({ hasText: child }).filter({ hasText: provider })).toContainText(
    'Yes',
  );
}
