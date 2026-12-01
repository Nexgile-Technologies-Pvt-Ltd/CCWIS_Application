import { expect, type Locator, type Page } from '@playwright/test';

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * PO 2026-11-11 (second-level menus): a horizontal sub-menu keeps one row of tabs; the sections that
 * do not fit sit behind its "More sections" button. Chooses a section from the row, or from "More"
 * when it is there (it then takes a place in the row). `role` is 'tab' for tab menus and 'button'
 * for link menus. It waits until the page shows the section in the row or in "More".
 */
export async function pickSection(
  scope: Page | Locator,
  role: 'tab' | 'button',
  opts: { name: string | RegExp; exact?: boolean },
): Promise<void> {
  const page = 'page' in scope && typeof scope.page === 'function' ? scope.page() : (scope as Page);
  const inRow = scope.getByRole(role, opts);
  const text =
    typeof opts.name === 'string'
      ? new RegExp(opts.exact ? `^\\s*${escape(opts.name)}\\s*$` : escape(opts.name), 'i')
      : opts.name;
  // A section moved into "More": its row item is hidden; find it by its label.
  const hiddenLabel = page.locator('ds-section-menu [hidden] .label').filter({ hasText: text });
  await expect
    .poll(async () => (await inRow.count()) > 0 || (await hiddenLabel.count()) > 0, { timeout: 15_000 })
    .toBe(true);
  if (await inRow.count()) {
    await inRow.first().click();
    return;
  }
  // `has` is relative to each menu: its own hidden item with that label.
  const menu = page
    .locator('ds-section-menu')
    .filter({ has: page.locator('[hidden] .label').filter({ hasText: text }) })
    .first();
  await menu.getByRole('button', { name: 'More sections' }).click();
  await menu.locator('.more-list').getByRole('button', { name: opts.name, exact: opts.exact }).click();
}
