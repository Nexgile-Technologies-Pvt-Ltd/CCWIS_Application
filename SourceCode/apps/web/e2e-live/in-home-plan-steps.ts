import { expect, type Page } from '@playwright/test';
import { approveOne, isoDay } from './live-session';
import type { InHomeFamily } from './in-home-steps';

/** A local date-time for a `datetime-local` input (YYYY-MM-DDTHH:mm). */
function localDateTime(): string {
  const d = new Date(Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Demo validation video 3 (frames f0109–f0230): the service plan with its goal, objective, action and
 * candidacy; the supervisor's signature capture and approval; the service agreement; the SAFE-C; and
 * the DECISION tab closure with the supervisor's approval. Synthetic data only.
 */

/** f0109–f0123: Add Service Plan, the goal from the list, the objective, the action and the candidacy. */
export async function buildServicePlan(page: Page, f: InHomeFamily): Promise<void> {
  await page.getByRole('tab', { name: 'Service plan' }).click();
  await page.getByRole('button', { name: 'Add service plan' }).click();
  await expect(page.getByText('Please fill CANS-F/CANS assessment').first()).toBeVisible();
  // f0111: the required messages before anything is entered.
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page.getByText('Please enter Service Plan Name (Format: Last Name Family Service Plan)'),
  ).toBeVisible();
  await expect(page.getByText('Please select Start Date')).toBeVisible();
  await expect(page.getByText('Please select End Date')).toBeVisible();
  await page.getByLabel(/^Service Plan Name/).fill(`${f.family} Family Service Plan`);
  await page.getByLabel(/^Start Date/).fill(isoDay(0));
  await page.getByLabel(/^End Date/).fill(isoDay(180));
  const benefiting = page.getByRole('group', { name: /^Persons Benefiting/ });
  await benefiting.getByLabel(f.parent).check();
  await benefiting.getByLabel(f.child).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Service plan created successfully.')).toBeVisible();
  // f0112: the plans grid, Delete, Import, Service Plan Versions and the goal progress.
  const grid = page.getByRole('table', { name: 'Service plans' });
  for (const h of ['Select plan', 'Service plan', 'Effective date', 'End date', 'Supervisor approval date'])
    await expect(grid.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Delete ${f.family} Family Service Plan` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close Plan' })).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Goals by status' })).toContainText('Total');
  // f0118–f0120: the goal from the goal list with its status.
  await page
    .getByLabel(/^Select the goal/)
    .selectOption({ label: 'Youth physical and mental health needs are met' });
  await page.locator('#ng-st').selectOption('in-progress');
  await page.getByRole('button', { name: 'Save goal' }).click();
  await expect(page.getByText('Goal added.')).toBeVisible();
  await page.getByRole('button', { name: /^Add objective/ }).click();
  const objective = page.getByRole('group', { name: /^New objective under/ });
  await objective.getByLabel(/^Objective/).fill('SYN: calmer evenings at home');
  await objective.getByLabel(/^Status/).selectOption('in-progress');
  await objective.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByText('Objective added.')).toBeVisible();
  const action = page.getByRole('group', { name: /^New action under/ });
  await action.getByLabel(/^Action Name/).fill('SYN: attend a weekly parenting group');
  await action.getByLabel(/^Person Responsible/).selectOption({ label: f.parent });
  await action.getByLabel(/^Start Date/).fill(isoDay(0));
  await action.getByLabel(/^End Date/).fill(isoDay(90));
  await action.getByLabel(/^Status/).selectOption('in-progress');
  await action
    .getByRole('group', { name: /^Persons Benefiting/ })
    .getByLabel(f.child)
    .check();
  await action.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByText('Action is created successfully')).toBeVisible();
  await expect(page.getByRole('table', { name: /^Actions under/ })).toContainText(f.parent);
  // f0109–f0115: the candidacy with EBP Referral Made, EBP Utilization and its Reason.
  await page.getByLabel('Traditional eligibility').check();
  await page.getByLabel(`Determination for ${f.child}`).selectOption('yes');
  await page.getByLabel('Prior Child Welfare Experience').check();
  await page.getByLabel(/^EBP Referral Made\?/).selectOption('yes');
  await page.getByLabel(/^EBP Utilization\?/).selectOption({ label: 'EBP Not Utilized' });
  await page
    .getByLabel(/^Reason/)
    .first()
    .selectOption({ label: 'Not Available at the Local Agency' });
  await page.getByRole('button', { name: `Save candidacy for ${f.child}` }).click();
  await expect(page.getByText('Candidacy saved.')).toBeVisible();
  await expect(
    page.getByRole('listitem').filter({ hasText: 'Candidacy determination for every child' }),
  ).toContainText(/done\s*1 of 1 children/);
}

/** f0127–f0135: the versions grid and the paper plane with its routing grid. */
export async function sendServicePlan(page: Page): Promise<void> {
  const versions = page.getByRole('table', { name: 'Service Plan Versions' });
  for (const h of ['Version Name', 'Persons Benefiting', 'Documents', 'Signatures', 'Status', 'Actions'])
    await expect(versions.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
  await expect(
    versions.getByRole('rowheader', { name: /^SPLAN- \d{2}\/\d{2}\/\d{4} .* (AM|PM)/ }),
  ).toBeVisible();
  await page.getByRole('button', { name: /^Send SPLAN- .* to supervisor$/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Send to supervisor' });
  await dialog.getByRole('radio', { name: 'SYN Case Supervisor' }).check();
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Service plan sent to your supervisor.')).toBeVisible();
}

/** f0138–f0157: the supervisor's inbox row, the signature on the pending version and the approval. */
export async function approveServicePlan(sup: Page, caseUrl: string, caseNumber: string): Promise<void> {
  await sup.goto('/app/work/approvals');
  await sup.getByRole('tab', { name: /^Cases pending approval/ }).click();
  // The tab's grid re-renders after the switch and may clear an early search: retry.
  await expect(async () => {
    await sup.getByRole('searchbox', { name: 'Search Approvals' }).fill(caseNumber);
    await expect(sup.getByRole('row', { name: /Service plan review/ })).toContainText(caseNumber, {
      timeout: 3_000,
    });
  }).toPass({ timeout: 30_000 });
  await sup.goto(caseUrl);
  await sup.getByRole('tab', { name: 'Service plan' }).click();
  await sup.getByRole('button', { name: /^Capture Signatures on SPLAN/ }).click();
  await sup.getByLabel(/^Signer/).selectOption('parent');
  await sup.getByLabel(/^Name/).first().fill('SYN Parent');
  await sup.getByLabel(/^How/).selectOption('refused');
  await sup.getByRole('button', { name: 'Record the signature' }).click();
  await expect(sup.getByText('Signature recorded.')).toBeVisible();
  await sup.getByRole('button', { name: /^Approve SPLAN/ }).click();
  await expect(
    sup.getByRole('table', { name: 'Service Plan Versions' }).getByRole('row').nth(1),
  ).toContainText(/Approved.*Decided .* · SYN Case Supervisor/);
  const grid = sup.getByRole('table', { name: 'Service plans' });
  await expect(grid.getByRole('row').nth(1)).not.toContainText('—');
}

/** f0159–f0168: the service agreement in one SEND FOR APPROVAL, then the supervisor's approval. */
export async function serviceAgreement(
  page: Page,
  sup: Page,
  caseUrl: string,
  caseNumber: string,
): Promise<void> {
  await page.goto(caseUrl);
  await page.getByRole('tab', { name: 'Service agreement' }).click();
  await page.getByRole('button', { name: 'Add agreement' }).click();
  await page.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText('Please select Family Member')).toBeVisible();
  await page.getByLabel('Signature obtained').check();
  await page.getByLabel(/Signed date/).fill(isoDay(-1));
  await page
    .getByRole('group', { name: /^Family member/ })
    .getByRole('checkbox')
    .first()
    .check();
  await page
    .getByLabel(/Why the family came to the attention/)
    .fill('SYN: the school asked for help at home after an exclusion.');
  await expect(page.getByLabel(/^Select supervisor/)).toHaveValue(/.+/);
  await page.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText('Agreement sent for approval.')).toBeVisible();
  const grid = page.getByRole('table', { name: 'Service agreements' });
  await expect(grid.getByRole('row').nth(1)).toContainText('Review');
  await approveOne(sup, 'Service agreement', caseNumber);
  await page.reload();
  await page.getByRole('tab', { name: 'Service agreement' }).click();
  await expect(grid.getByRole('row').nth(1)).toContainText('Approved');
  await expect(grid.getByRole('button', { name: /^Download the agreement/ })).toBeVisible();
}

/** f0169–f0218: the SAFE-C for the child, its validation, the submission and the supervisor's decision. */
export async function safetyAssessment(
  page: Page,
  sup: Page,
  caseUrl: string,
  caseNumber: string,
  f: InHomeFamily,
) {
  await page.goto(caseUrl);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  const templates = page.getByRole('table', { name: 'Assessment Template' });
  for (const t of ['CANS-F', 'Home Health Report', 'Safety Assessment', 'Family Risk Assessment'])
    await expect(templates.getByRole('cell', { name: t, exact: true })).toBeVisible();
  await page.getByLabel('Assessment to complete').selectOption('safe-c');
  await page.locator('#ca-c').selectOption({ label: f.child });
  await page.getByRole('button', { name: 'ADD ANOTHER', exact: true }).first().click();
  await page
    .getByRole('table', { name: 'Children assessed' })
    .getByLabel('Child Name, row 1')
    .selectOption({ label: f.child });
  const influence = (n: number) => page.getByRole('group', { name: new RegExp(`^${n}\\. `) });
  for (let n = 1; n <= 18; n++) await influence(n).getByRole('radio', { name: 'No', exact: true }).check();
  // f0195–f0196: the missing completion date-time is named.
  await page.getByRole('button', { name: 'Send to the supervisor' }).click();
  await expect(
    page.getByRole('link', { name: 'Please select Safety Assessment Completion Date Time.' }),
  ).toBeVisible();
  await page.getByRole('textbox', { name: /^Safety Assessment Completion Date Time/ }).fill(localDateTime());
  await page.getByRole('button', { name: 'Send to the supervisor' }).click();
  await expect(page.getByText('Assessment sent to the supervisor. Result: safe.')).toBeVisible();
  await sup.goto('/app/work/approvals');
  await sup.getByRole('tab', { name: /^Assessments pending approval/ }).click();
  for (const h of ['Intake number', 'Head of household', 'Sub type', '24 hour approval'])
    await expect(sup.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
  await approveOne(sup, 'Safety Assessment', caseNumber);
}

/** f0222–f0230 and the dense frames to 46m54s: Status/Decision, the checklist, the supervisor's approval. */
export async function closeCase(page: Page, sup: Page, caseUrl: string, f: InHomeFamily): Promise<void> {
  await page.goto(caseUrl);
  await expect(page.getByRole('button', { name: /^Confirm/ }).first()).toBeVisible();
  for (let i = await page.getByRole('button', { name: /^Confirm/ }).count(); i > 0; i--) {
    await page
      .getByRole('button', { name: /^Confirm/ })
      .first()
      .click();
    await expect(page.getByRole('button', { name: /^Confirm/ })).toHaveCount(i - 1);
  }
  await page.getByRole('tab', { name: 'Closure' }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Please enter all required fields: Status and Decision.')).toBeVisible();
  await page.locator('#sd-status').selectOption('closed');
  await page.locator('#sd-dec').selectOption('close-case');
  await page.getByLabel('Review comments').fill('SYN: the family worked well with the worker.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const checklist = page.getByRole('dialog', { name: 'Case Closure Checklist' });
  await expect(checklist).toContainText('All unchecked items must be completed to close the case.');
  await expect(checklist).not.toContainText('not done');
  await checklist.getByRole('button', { name: 'Confirm closure' }).click();
  await expect(page.getByText('Disposition updated successfully.')).toBeVisible();
  await expect(page.getByText('Open / In progress')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Status and decision requests' })).toContainText('Review');
  await sup.goto(caseUrl);
  await sup.getByRole('tab', { name: 'Closure' }).click();
  await sup.getByRole('radio', { name: 'Approve' }).check();
  await sup.getByRole('button', { name: 'Submit' }).click();
  await expect(sup.getByText('Case closed.')).toBeVisible();
  await expect(sup.getByText(/^Closed \/ Close/)).toBeVisible();
  const header = sup.getByRole('region', { name: /^Case SVC-/ });
  await expect(header.getByRole('definition').filter({ hasText: /^—$/ }).first()).toBeVisible();
  await expect(header).not.toContainText('SYN Case Worker');
  await expect(sup.getByRole('heading', { name: 'Re-open case' })).toBeVisible();
  await expect(sup.getByRole('table', { name: 'Status and decision requests' })).toContainText('Approved');
  void f;
}
