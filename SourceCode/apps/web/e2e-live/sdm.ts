import { expect, type Page } from '@playwright/test';

/**
 * Increment 85: completes the SDM screening tool on the wizard's screening step: the three
 * mandatory questions answered "No", the given maltreatment item marked, and the worker agreeing.
 * Increment 173: no item ticks nothing (an Active SEN child ticks Substance Exposed Newborn itself).
 */
export async function completeSdm(page: Page, item: string): Promise<void> {
  for (const q of [
    'Provider-involved maltreatment',
    'Child fatality or near fatality',
    'Concern for trafficking',
  ])
    await page
      .getByRole('group', { name: `${q} (required)` })
      .getByLabel('No')
      .check();
  if (item) await page.getByLabel(item).check();
  // Increment 144 (CJAMS): the response time decision, as the training video answers it.
  await page.getByRole('radio', { name: /^No immediate response criteria exist/ }).check();
  await page
    .getByRole('group', { name: 'Your recommendation to the supervisor (required)' })
    .getByLabel('Agree with the screening tool result')
    .check();
  await page.getByRole('button', { name: 'Save and calculate' }).click();
  await expect(page.getByText('Screening tool saved. The result below is updated.')).toBeVisible();
  // The page reloads the report; the result then names the SDM reason.
  await expect(page.getByText(/^Screening tool: /).first()).toBeVisible();
}
