import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Increment 106: worker options end with a caseload (" · 3 open cases") that changes run to run, so
 * choose the option whose text starts with the given name and role.
 */
export async function pickWorker(select: Locator, text: string): Promise<void> {
  const value = await select.locator('option', { hasText: text }).first().getAttribute('value');
  await select.selectOption(value ?? '');
}

/**
 * Increment 145 (CJAMS Supervisor List): after the submit button, choose the supervisor in the
 * dialog and send the intake.
 */
export async function chooseSupervisor(page: Page, name = 'SYN Case Supervisor'): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Supervisor List' });
  await dialog.getByRole('radio', { name }).check();
  await dialog.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(dialog).toBeHidden();
}

/**
 * Increment 145 (CJAMS Assign Case after "Intake Approved Successfully"): check the worker in the
 * dialog (any unit), give the responsibility and assign.
 */
export async function assignInDialog(
  page: Page,
  worker = 'SYN Case Worker',
  responsibility = 'family',
): Promise<void> {
  const dialog = page.getByRole('dialog', { name: /^Assign (Service )?Case$/ });
  await expect(dialog.getByText('Intake Approved Successfully.')).toBeVisible();
  await dialog.getByLabel('Filter By UNIT').selectOption('');
  await dialog.getByRole('checkbox', { name: worker, exact: true }).check();
  await dialog.getByLabel(`Responsibility for ${worker}`).selectOption(responsibility);
  await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** Increment 145: ASSIGN LATER keeps the new case with the approving supervisor. */
export async function assignLater(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: /^Assign (Service )?Case$/ });
  await dialog.getByRole('button', { name: 'Assign later', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/waits with you to be assigned/)).toBeVisible();
}
