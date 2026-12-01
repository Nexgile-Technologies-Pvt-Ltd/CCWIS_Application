import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/**
 * The axe rule tags every accessibility test runs (increment 131: one place instead of a copy per
 * spec). Increment 199: the gate is WCAG 2.2 AA (the product owner's UI rules, 2026-11-03,
 * docs/design/ux-modernization-rules.md §6), so the 2.2 rules always run: today axe has one, target
 * size (2.5.8). `wcag22a` has no axe rule yet; it is listed so new ones run when axe adds them.
 */
export const WCAG_TAGS: readonly string[] = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa',
];

/** Zero violations of the configured WCAG level on the page as it is now. */
export async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();
  expect(results.violations).toEqual([]);
}
