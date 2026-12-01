import { expect, type Page } from '@playwright/test';
import { completeNewPerson } from './add-person';
import { assignInDialog, chooseSupervisor } from './pick';
import { isoDay } from './live-session';

/**
 * Demo validation video 3 ("Request for Services / In-Home Services", frames f0001–f0115): the intake
 * worker's request, the supervisor's approval with the Assign Service Case dialog, and the family
 * worker's program assignments and person maintenance, as the video shows them. Synthetic data only.
 */
export interface InHomeFamily {
  readonly family: string;
  readonly parent: string;
  readonly child: string;
}

/** f0002–f0009: a new intake with purpose Request for Services, E-mail, the reporter and a quick card. */
export async function startRequest(page: Page, f: InHomeFamily): Promise<string> {
  await page.getByRole('link', { name: 'New report' }).first().click();
  await page.getByLabel('Request for Services', { exact: true }).check();
  await page.getByLabel('E-mail', { exact: true }).check();
  await page.getByRole('button', { name: 'Start the report' }).click();
  await page.waitForURL(/intake\/reports\//);
  const reportUrl = page.url().split('?')[0] ?? '';
  // f0002: the intake number, Created, Received, Author, Head of household, Purpose, Jurisdiction.
  const header = page.getByRole('region', { name: 'Contact details' });
  for (const term of ['Intake number', 'Created', 'Received', 'Author', 'Head of household', 'Jurisdiction'])
    await expect(header.getByRole('term').filter({ hasText: new RegExp(`^${term}$`) })).toBeVisible();
  await expect(header).toContainText('Request for services');
  await expect(header).toContainText('E-mail');
  // f0002, f0009: the reporter (Education personnel), title, organization, phone and extension.
  await page.getByLabel('Role (required)').selectOption({ label: 'Education personnel' });
  await page.getByLabel('First name (required)').fill('SYN');
  await page.getByLabel('Last name (required)').fill('Teacher');
  await page.getByLabel('Title', { exact: true }).fill('Teacher');
  await page.getByLabel('Organization').fill('SYN Elementary School');
  await page.getByRole('textbox', { name: 'Phone', exact: true }).fill('555-0100');
  await page.getByLabel('Extension').fill('12');
  // f0007: a quick person card for the child mentioned on the call.
  await page.getByLabel('First name on the card (required)').fill(f.child.split(' ')[0] ?? '');
  await page.getByLabel('Last name on the card (required)').fill(f.family);
  await page.getByLabel('Role in the report (required)').selectOption('child');
  await page.getByRole('button', { name: 'Add quick person card' }).click();
  await expect(page.getByText(f.child, { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.locator('#step-heading')).toContainText('Persons involved');
  return reportUrl;
}

/**
 * f0010–f0040: Persons Involved with its sub-tabs; the parent (head of household) and the child are
 * searched, not found and added through the whole ADD PERSON INVOLVED profile; each save shows the
 * "Identify active persons" note and the Inactive counter grows.
 */
export async function addFamily(page: Page, f: InHomeFamily): Promise<void> {
  await expect(page.getByText('At least one family member is required.')).toBeVisible();
  const tabs = page.getByRole('tablist', { name: 'Persons involved' });
  for (const name of [
    'Active in household',
    'Active others',
    'Inactive',
    'Collateral',
    'Quick person history',
  ])
    await expect(tabs.getByRole('tab', { name: new RegExp(`^${name} \\d+$`) })).toBeVisible();
  const people = [
    [f.parent, '1987-02-02', 'Parent'],
    [f.child, '2017-07-07', 'Child'],
  ] as const;
  let inactive = 0;
  for (const [name, dob, role] of people) {
    await page.getByLabel('Given name').fill(name.split(' ')[0] ?? '');
    await page.getByLabel('Family name (required)').fill(f.family);
    await page.getByLabel('Date of birth').fill(dob);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'Create new person' }).click();
    const add = page.locator('section', { has: page.getByRole('heading', { name: 'Add person involved' }) });
    // f0022: Person Role, Role, Head of household, the safety questions and the marital status.
    await expect(add.getByRole('group', { name: 'Person role (required)' })).toBeVisible();
    await expect(add.getByRole('group', { name: 'Worker safety' })).toBeVisible();
    if (role === 'Parent') await add.getByLabel('Head of household').check();
    await completeNewPerson(page, role, dob);
    // f0023: "Identify Active Persons": the saved record is in the Inactive section.
    await expect(page.getByText('Identify active persons')).toBeVisible();
    await expect(page.getByText(/listed in the Inactive section/)).toBeVisible();
    inactive += 1;
    await expect(tabs.getByRole('tab', { name: `Inactive ${inactive}` })).toBeVisible();
  }
  // f0026: the head of household shows in the header.
  await expect(page.getByRole('region', { name: 'Contact details' })).toContainText(f.parent);
}

/** f0041–f0045: the relationship (parent is the biological parent and caregiver of the child). */
export async function recordRelationship(page: Page, f: InHomeFamily): Promise<void> {
  await page.getByRole('tab', { name: 'Relationships' }).click();
  await page.getByRole('radio', { name: f.child }).check();
  await expect(page.getByText(`Showing relationships with`)).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`^Edit what ${f.parent.split(' ')[0]}`) }).click();
  await page.getByLabel(/is the … of/).selectOption('biological-parent');
  await page.getByRole('checkbox', { name: `Is caregiver of ${f.child}`, exact: true }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  // Increment 149: Gender is required (female), so the derived label is gendered.
  const row = page.locator('#intake-panel').getByRole('listitem').filter({ hasText: f.parent });
  await expect(row).toContainText('Biological mother');
  await expect(row).toContainText('Caregiver');
}

/** f0003–f0006: The request: narrative, history clearance, In Home Services and its sub-type. */
export async function recordRequest(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'The request' }).click();
  await expect(page.locator('#step-heading')).toContainText('The request');
  await page
    .getByRole('textbox', { name: /What the caller described/ })
    .fill('SYN: the school asks for help at home for the family after an exclusion.');
  await page
    .getByRole('textbox', { name: /^History Clearance Information/ })
    .fill('SYN: no prior CPS or in-home history found.');
  const types = page.getByRole('group', { name: /Type of request/ });
  for (const t of [
    'In-home services',
    'Non-CPS services',
    'CPS history clearance',
    'Interstate placement (ICPC)',
  ])
    await expect(types.getByLabel(t)).toBeVisible();
  await types.getByLabel('In-home services').check();
  const sub = page.getByRole('group', { name: /In-home services sub-type/ });
  for (const t of ['Request of other agency', 'Voluntary placement', 'Services to families and children'])
    await expect(sub.getByLabel(t)).toBeVisible();
  await sub.getByLabel('Services to families and children').check();
  // C-46: the two product-only fields stay optional; the request saves without them.
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.locator('#step-heading')).toContainText('Decision');
}

/** f0046–f0048: the worker's Decision (Status Review, Screen In per sub-type) and the Supervisor List. */
export async function submitRequest(page: Page): Promise<void> {
  await expect(page.getByLabel('Status (required)')).toHaveValue('review');
  const grid = page.getByRole('table', { name: 'Intake decision by sub-type' });
  await expect(grid).toContainText('In-home services');
  await grid.getByRole('combobox', { name: /^Intake recommendation/ }).selectOption({ label: 'Screen In' });
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  const dialog = page.getByRole('dialog', { name: 'Supervisor List' });
  for (const h of ['Name', 'Agency', 'Type of worker', 'Unit'])
    await expect(dialog.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
  await chooseSupervisor(page);
  await expect(page.getByText('Waiting for the supervisor').first()).toBeVisible();
}

/**
 * f0049–f0061: the supervisor finds the intake under Pending review, approves it, and assigns the
 * family worker in the Assign Service Case dialog with its Program Area and Program Sub Area.
 */
export async function approveAndAssign(
  sup: Page,
  reportUrl: string,
  reportNumber: string,
): Promise<{ caseUrl: string; caseNumber: string }> {
  await sup.goto('/app/home');
  // f0050: the supervisor's Intake summary, Pending review, lists the submitted request.
  await sup.getByRole('searchbox', { name: 'Search Intake summary' }).fill(reportNumber);
  await expect(sup.getByRole('link', { name: reportNumber })).toBeVisible();
  await sup.goto(reportUrl);
  await expect(sup.getByRole('table', { name: 'Intake decision by sub-type' })).toContainText('Screen In');
  await sup.getByLabel(/Approve: open a service case/).check();
  await sup.getByRole('button', { name: 'Record decision' }).click();
  const dialog = sup.getByRole('dialog', { name: 'Assign Service Case' });
  await expect(dialog.getByText('Intake Approved Successfully.')).toBeVisible();
  const caseNumber =
    /SVC-\d{2}-\d{5}/.exec((await dialog.getByText(/Created Service Case #/).textContent()) ?? '')?.[0] ?? '';
  expect(caseNumber).not.toBe('');
  for (const h of [
    'Responsibility',
    'Case load',
    'Availability',
    'Zip code',
    'Type of worker',
    'Unit',
    'Total cases',
  ])
    await expect(dialog.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Supervisors' })).toBeVisible();
  await dialog.getByLabel(/^Program Area/).selectOption('in-home-services');
  await dialog.getByLabel(/^Program Sub Area/).selectOption({ label: 'Consolidated services' });
  await assignInDialog(sup);
  await expect(sup.getByText('Service Case assigned successfully!')).toBeVisible();
  await sup.getByRole('button', { name: 'Open the case' }).click();
  await sup.waitForURL(/casework\/cases\//);
  const caseUrl = sup.url().split('?')[0] ?? '';
  await expect(sup.getByRole('heading', { level: 1 })).toContainText(caseNumber);
  return { caseUrl, caseNumber };
}

/** f0064–f0073: the Case Notifications action, then a program assignment makes each person Active. */
export async function activatePersons(page: Page, f: InHomeFamily): Promise<void> {
  const notifications = page.getByRole('region', { name: 'Case notifications' });
  await expect(notifications).toContainText('Identify active persons');
  const persons = page.getByRole('tablist', { name: 'Persons' });
  await expect(persons.getByRole('tab', { name: 'Inactive 2' })).toBeVisible();
  const assignments = page.getByRole('region', { name: 'Program assignments', exact: true });
  for (const name of [f.parent, f.child]) {
    await assignments.getByRole('button', { name: 'Add assignment' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add assignment' });
    await dialog.getByLabel(/^Person/).selectOption({ label: name });
    await dialog.getByRole('button', { name: 'Next' }).click();
    await dialog.getByLabel(/^Program Area/).selectOption('in-home-services');
    // f0071: the sub areas of the in-home program; Kinship navigator is not offered.
    const sub = dialog.getByLabel(/^Program Sub Area/);
    await expect(sub.locator('option', { hasText: 'Kinship navigator' })).toBeDisabled();
    await sub.selectOption({ label: 'Consolidated services' });
    await dialog.getByLabel(/^Start Date/i).fill(isoDay(0));
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(`Program assignment added for ${name}.`).first()).toBeVisible();
  }
  await expect(persons.getByRole('tab', { name: 'Active in household 2' })).toBeVisible();
  await expect(persons.getByRole('tab', { name: 'Inactive 0' })).toBeVisible();
  // The panel shows only while it has something to say; once everyone is active it goes away.
  await expect(page.getByText('Identify active persons')).toHaveCount(0);
  // f0073: the card shows the program and the person's DOB, age, gender and roles.
  const card = page.getByRole('article', { name: f.parent });
  await expect(card).toContainText('In-home services · Consolidated services');
  for (const term of ['Date of birth', 'Age at referral', 'Gender', 'Address', 'Roles'])
    await expect(card.getByRole('term').filter({ hasText: new RegExp(`^${term}$`) })).toBeVisible();
}

/** f0074–f0085: the parent's address and phone from the case Persons card. */
export async function maintainParent(page: Page, caseUrl: string, f: InHomeFamily): Promise<void> {
  await page.goto(caseUrl);
  await page.getByRole('link', { name: `Edit person of ${f.parent}` }).click();
  await page.getByRole('tab', { name: 'Address', exact: true }).click();
  await page.getByRole('button', { name: 'Add address' }).click();
  await page.getByLabel('Is this a household member').check();
  await page.getByLabel(/^Address type/).selectOption({ label: 'Home' });
  await page.getByLabel(/^Address line 1/).fill('12 SYN Maple Street');
  await page.getByLabel(/^State/).selectOption('MN');
  await page.getByLabel(/^City/).fill('SYN Town');
  await page.getByLabel(/^Zip code/).fill('55101');
  await page.getByLabel(/^Start date/).fill(isoDay(-30));
  await page.getByLabel(/^Approximate duration of stay/).fill('SYN 2 years');
  await page.getByLabel(/^Known danger at address/).selectOption('no');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Address saved.')).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Current address/ })).toBeChecked();
  await expect(page.getByText(/No known danger/).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Contact info' }).click();
  await page.getByRole('button', { name: 'Add phone number' }).click();
  await page.getByLabel(/^Phone number/).fill('555-0101');
  await page.getByLabel(/^Type/).selectOption({ label: 'Cell' });
  await page.getByLabel('Primary phone number').check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Phone number saved.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Phone' })).toContainText('Cell');
}

/** f0086–f0093: the child's school on the Education tab (school directory type-ahead). */
export async function maintainChildEducation(page: Page, caseUrl: string, f: InHomeFamily): Promise<void> {
  await page.goto(caseUrl);
  await page.getByRole('link', { name: `Edit person of ${f.child}` }).click();
  await page.getByRole('tab', { name: 'Education', exact: true }).click();
  // f0092: "+ Add New Education Info" opens the Education details form.
  await page.getByRole('button', { name: /Add new education info/i }).click();
  // The directory loads after the tab opens: wait for its schools before typing the name.
  await expect(page.locator('#ed-schools option').first()).toBeAttached();
  const school = (await page.locator('#ed-schools option').first().getAttribute('value')) ?? '';
  await page.getByLabel(/School name/).fill(school);
  // The directory fills the office number and the school address (C-233, C-247).
  await expect(page.getByLabel('Main office number')).not.toHaveValue('');
  await expect(page.getByLabel('Address line 1')).not.toHaveValue('');
  await page.getByLabel(/^Enrollment date/).fill(isoDay(-60));
  await page.getByLabel(/^Attendance start date/).fill(isoDay(-60));
  await page.getByLabel(/^Highest grade completed/).selectOption({ label: 'Grade 2' });
  await page.getByLabel(/^Current grade/).selectOption({ label: 'Grade 3' });
  await page.getByLabel(/^School enrollment type/).selectOption({ label: 'Elementary' });
  await page
    .getByRole('group', { name: /^Special education\?/ })
    .getByRole('radio', { name: 'No' })
    .check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(/^Education details saved successfully/i).first()).toBeVisible();
  await expect(page.getByText(school).first()).toBeVisible();
}
