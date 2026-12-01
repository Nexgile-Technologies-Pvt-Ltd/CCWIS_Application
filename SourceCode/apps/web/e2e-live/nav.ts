import { expect, type Page } from '@playwright/test';
import { NAV_GROUPS } from '../src/app/core/shell/main-nav';

/**
 * Increment 195: go to a main-navigation destination by name. Increment 199: the main navigation
 * is the LEFT side navigation, where every destination is a link (with its words, or as an icon
 * named by them when the navigation is collapsed); below 768px it opens from the Menu button in
 * the header, as a dialog. Increment 224: in the expanded side navigation a group with two or more
 * destinations is an expandable item; its button is opened first when the link is hidden in it.
 * Works for each.
 */
export async function goByMainNav(page: Page, destination: string): Promise<void> {
  const group = NAV_GROUPS.find((g) => g.items.some((i) => i.label === destination));
  if (!group) throw new Error(`No main-navigation destination named ${destination}`);
  const nav = page.getByRole('navigation', { name: 'Main' });
  const link = nav.getByRole('link', { name: destination, exact: true });
  const toggle = nav.getByRole('button', { name: group.label, exact: true });
  const menu = page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true });
  // The phone Menu button is in the page (hidden) on wider screens too, so wait for one to show.
  await expect(async () => {
    expect((await link.isVisible()) || (await toggle.isVisible()) || (await menu.isVisible())).toBe(true);
  }).toPass();
  if (!(await link.isVisible())) {
    if (await toggle.isVisible()) {
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    } else await menu.click();
  }
  await link.click();
}
