import { expect, type Page } from '@playwright/test';
import { randomFamily } from './live-session';

/**
 * Increment 232: the state the removal walk's steps share (one serial run), and the finance page
 * helpers its payment steps use. Split out of removal.live.spec.ts (over 400 lines).
 */
export interface RemovalWalk {
  readonly family: string;
  reportUrl: string;
  investigationUrl: string;
  investigationNumber: string;
  caseUrl: string;
  caseNumber: string;
  /** The purchase authorization's number, paid in the payments step (increments 45, 46, 238). */
  paNumber: string;
}

export const newRemovalWalk = (): RemovalWalk => ({
  family: randomFamily(),
  reportUrl: '',
  investigationUrl: '',
  investigationNumber: '',
  caseUrl: '',
  caseNumber: '',
  paNumber: '',
});

/**
 * The payment month the walk works in: the month of the foster home placement's first night in the
 * agency's time zone. That placement starts 29 hours earlier and, since increment 176, exits 3 hours
 * earlier, so its first night is its only sure paid night (yesterday's month missed it in the small
 * hours of the first of a month).
 */
export function paymentMonth(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' })
    .format(new Date(Date.now() - 29 * 3600_000))
    .slice(0, 7);
}

export async function showMonth(page: Page, month: string): Promise<void> {
  // Let the page load its default (current) month first, or that load lands after ours.
  await expect(page.getByRole('table', { name: 'Placement validations' })).toBeVisible();
  await page.locator('#month').fill(month);
  await page.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(page.locator('#month')).toHaveValue(month);
}

/**
 * A run left in draft by an earlier, failed walk blocks a new one for the month ("A run for this
 * month is already in progress"): cancel any draft or returned run of the type first.
 */
export async function clearOpenRuns(fin: Page, type: string): Promise<void> {
  for (const status of ['Draft', 'Returned']) {
    for (let i = 0; i < 5; i++) {
      await fin.goto('/app/finance');
      // Wait for the runs grid, then filter it by status: the open run may be on a later page.
      const statuses = fin.getByRole('group', { name: 'Filter Payment runs by status' });
      // The status filter shows only when the runs have more than one status: none means no open run.
      await expect(fin.getByRole('table', { name: 'Payment runs' })).toBeVisible();
      if ((await statuses.count()) === 0) break;
      const filter = statuses.getByRole('button', { name: new RegExp(`^${status} \\d+`) });
      if ((await filter.count()) === 0) break;
      await filter.click();
      const open = fin.getByRole('row').filter({ hasText: type }).filter({ hasText: status });
      if ((await open.count()) === 0) break;
      await open.first().getByRole('link').first().click();
      await fin.getByRole('button', { name: 'Cancel the run' }).click();
      await expect(fin.getByText('Run cancelled.')).toBeVisible();
    }
  }
}
