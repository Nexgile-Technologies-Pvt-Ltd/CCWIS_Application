import { expect, type Page } from '@playwright/test';

/**
 * Unified pass (U-EXPAND): long forms fold their sections (FormAssistService). A supplementary
 * section starts closed once its required answers are given, so a test opens it as a user would:
 * the section's header button is "Show the fields of …" while closed, "Hide the fields of …" open.
 */
export async function openSection(page: Page, name: string): Promise<void> {
  const show = page.getByRole('button', { name: `Show the fields of ${name}`, exact: true });
  const hide = page.getByRole('button', { name: `Hide the fields of ${name}`, exact: true });
  await expect(show.or(hide)).toHaveCount(1);
  if (await show.count()) await show.click();
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
}
