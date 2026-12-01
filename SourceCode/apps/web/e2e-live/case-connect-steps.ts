import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Increment 232: Case Connect from the CPS case (225, with OOH Q-1's accepted Unsafe safety
 * assessment) and the supervisor's assign inbox (246), for the live walks. Synthetic data only.
 */

/**
 * OOH-6 and OOH Q-1 (Case Connect needs an accepted Unsafe safety assessment, an agency setting that
 * is on by default): on the CPS case's Assessments tab the worker records each child's safety
 * assessment with the decision Unsafe; the supervisor accepts each from the approval queue.
 */
export async function acceptedUnsafeSafety(
  worker: Page,
  sup: Page,
  investigationUrl: string,
  investigationNumber: string,
  children: readonly string[],
): Promise<void> {
  await worker.goto(investigationUrl);
  await worker.getByRole('tab', { name: 'Assessments' }).click();
  for (const child of children) {
    await worker.getByLabel('Child', { exact: true }).selectOption({ label: child });
    await worker.getByLabel('Safety decision (required)').selectOption('unsafe');
    await worker.getByLabel('Child lacks adequate supervision').check();
    await worker.getByLabel('Describe the threats observed').fill('SYN: no adult at home for two days.');
    await worker.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(worker.getByText('Assessment submitted to your supervisor.')).toBeVisible();
  }
  await sup.goto('/app/work/approvals');
  await sup.getByRole('searchbox', { name: 'Search Approvals' }).fill(investigationNumber);
  const approve = sup.getByRole('button', { name: `Approve Safety assessment · ${investigationNumber}` });
  await expect(approve).toHaveCount(children.length);
  for (let left = children.length; left > 0; left--) {
    await approve.first().click();
    await sup
      .getByRole('dialog', { name: 'Please confirm decision : Approved' })
      .getByRole('button', { name: 'Approve' })
      .click();
    await expect(approve).toHaveCount(left - 1);
  }
}

/** Increment 225 (OOH-7): the worker asks for a service case from the CPS case header. */
export async function requestCaseConnect(page: Page, investigationUrl: string): Promise<void> {
  await page.goto(investigationUrl);
  await page.getByRole('button', { name: 'Case Connect', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Service Case - Connect' });
  await expect(dialog.getByText(/There is no currently connected service case/)).toBeVisible();
  await dialog.getByLabel(/^Note to your supervisor/).fill('SYN: the child cannot stay home safely.');
  await dialog.getByRole('button', { name: 'Yes, send for approval' }).click();
  await expect(page.getByText('Request to open a service case sent to your supervisor.')).toBeVisible();
  await expect(page.getByText('Case Connect requested').first()).toBeVisible();
}

/**
 * Increment 225 (OOH-8): the supervisor's Case connect review from the approval queue: Create a new
 * service case, Finish. Returns the new case number; the dialog stays on its confirmation step.
 */
export async function connectNewServiceCase(
  sup: Page,
  investigationNumber: string,
): Promise<{ dialog: Locator; caseNumber: string }> {
  await sup.goto('/app/work/approvals');
  await sup.getByRole('searchbox', { name: 'Search Approvals' }).fill(investigationNumber);
  await sup
    .getByRole('button', { name: `Case Connect Service case connection · ${investigationNumber}` })
    .click();
  const dialog = sup.getByRole('dialog', { name: 'Service Case - Connect' });
  await dialog.getByRole('radio', { name: 'Create a new service case' }).check();
  await dialog.getByRole('button', { name: 'Finish' }).click();
  const done = dialog.getByText(/^Service case created: SVC-\d{2}-\d{5}/);
  await expect(done).toBeVisible();
  const caseNumber = /SVC-\d{2}-\d{5}/.exec((await done.textContent()) ?? '')?.[0] ?? '';
  return { dialog, caseNumber };
}

/**
 * Increment 246 (B1): the supervisor's assign inbox (ASSIGN SERVICE CASE, To be assigned), ASSIGN on
 * the case's row, then Route Service Case: the worker, Responsibility Family, the program, Assign.
 */
export async function assignFromInbox(
  sup: Page,
  caseNumber: string,
  worker = 'SYN Case Worker',
): Promise<void> {
  const inbox = sup.getByRole('region', { name: 'Assign case' });
  await inbox
    .getByRole('group', { name: 'Which kind of case' })
    .getByRole('button', { name: 'Assign service case' })
    .click();
  await inbox
    .getByRole('group', { name: 'Which cases' })
    .getByRole('button', { name: /^To be assigned/ })
    .click();
  const row = inbox.getByRole('button', { name: `Assign case ${caseNumber}` });
  // The grid shows ten cases a page; earlier walks leave cases to be assigned.
  for (let i = 0; i < 30 && !(await row.isVisible()); i++) {
    const next = inbox.getByRole('button', { name: 'Next page' });
    if (!(await next.isVisible()) || (await next.isDisabled())) break;
    await next.click();
  }
  await row.click();
  const dialog = sup.getByRole('dialog', { name: 'Route Service Case' });
  await dialog.getByLabel('Filter By UNIT').selectOption('');
  await dialog.getByRole('checkbox', { name: worker, exact: true }).check();
  await dialog.getByLabel(`Responsibility for ${worker}`).selectOption('family');
  for (const label of [/^Program Area/, /^Program Sub Area/]) {
    const select = dialog.getByLabel(label);
    if ((await select.isEnabled()) && !(await select.inputValue())) await select.selectOption({ index: 1 });
  }
  await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(sup.getByText('Service Case assigned successfully!').first()).toBeVisible();
}
