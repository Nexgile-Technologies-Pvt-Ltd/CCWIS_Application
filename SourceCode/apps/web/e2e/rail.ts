import { expect, type Page } from '@playwright/test';
import { inlineCase } from '../../../packages/design/angular/inline-case';

/**
 * Increment 199: below 80rem (the tablet projects) a page's right rail starts collapsed behind its
 * "Show <label>" button, so forms and tables keep their width. A test that checks what the rail
 * shows opens it first; on wide screens and phones the rail is already open and this does nothing.
 */
export async function showRail(page: Page, label: string): Promise<void> {
  const name = inlineCase(label);
  const show = page.getByRole('button', { name: `Show ${name}`, exact: true });
  const hide = page.getByRole('button', { name: `Hide ${name}`, exact: true });
  await expect(show.or(hide)).toBeVisible();
  if (await show.isVisible()) await show.click();
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
}
