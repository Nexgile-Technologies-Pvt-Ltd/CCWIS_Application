import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { WCAG_TAGS } from './axe';
import { mockApi } from './mock-api';

/**
 * Increment 251 (look kit, docs/design/look-kit.md): every look kit piece on the design-system
 * page, with zero WCAG 2.2 AA violations per piece. Desktop runs at 1440px; tablets at 1024 and
 * 768; the phone at 390. Synthetic data only.
 */
async function axeOn(page: Page, selector: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags([...WCAG_TAGS])
    .analyze();
  expect(results.violations).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await page.goto('/app/design-system');
  await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible();
});

test('page headers: breadcrumb, title, art and the greeting', async ({ page }) => {
  const kit = page.locator('#kit-headers');
  await expect(kit.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link')).toHaveText('Workspace');
  await expect(kit.getByRole('heading', { level: 1, name: 'Example module' })).toBeVisible();
  await expect(kit.getByRole('heading', { level: 1, name: 'Good afternoon, Avery' })).toBeVisible();
  await expect(kit.getByText('Thursday, November 5, 2026')).toBeVisible();
  for (const art of await kit.locator('ds-illustration').all())
    await expect(art).toHaveAttribute('aria-hidden', 'true');
  await axeOn(page, '#kit-headers');
});

test('KPI tiles drill down; figures and status tiles', async ({ page }) => {
  const kit = page.locator('#kit-kpis');
  const overdue = kit.getByRole('button', { name: /^Overdue items 3/ });
  await overdue.click();
  await expect(overdue).toHaveAttribute('aria-pressed', 'true');
  await expect(kit.getByText('Showing overdue')).toBeVisible();
  await expect(
    kit.getByRole('group', { name: 'Example figures' }).getByText('Have prior records'),
  ).toBeVisible();
  const status = kit.getByRole('group', { name: 'Example statuses' });
  await expect(status.getByRole('button')).toHaveCount(4);
  await status.getByRole('button', { name: /^Returned 1/ }).click();
  await expect(status.getByRole('button', { name: /^Returned 1/ })).toHaveAttribute('aria-pressed', 'true');
  await axeOn(page, '#kit-kpis');
});

test('work queue: tabs, chips, groups, rows and pages', async ({ page }) => {
  const kit = page.locator('#kit-queue');
  const tabs = kit.getByRole('tablist', { name: 'Example work' });
  await expect(tabs.getByRole('tab', { name: 'My work queue' })).toHaveAttribute('aria-selected', 'true');
  const chips = kit.getByRole('group', { name: 'Show in the example work queue' });
  await expect(chips.getByRole('button', { name: 'All 13' })).toHaveAttribute('aria-pressed', 'true');
  await expect(kit.getByRole('button', { name: 'Overdue (2)' })).toHaveAttribute('aria-expanded', 'true');
  await expect(kit.getByText('2 days overdue')).toBeVisible();
  await expect(kit.getByRole('link', { name: 'Open SYN-REC-0101' })).toBeVisible();
  await expect(kit.getByText('Showing 1–10 of 13')).toBeVisible();
  await axeOn(page, '#kit-queue');
  await kit
    .getByRole('navigation', { name: 'Pages of the example work queue' })
    .getByRole('button', { name: 'Next page' })
    .click();
  await expect(kit.getByText('Showing 11–13 of 13')).toBeVisible();
  await chips.getByRole('button', { name: /^Overdue/ }).click();
  await expect(kit.getByRole('button', { name: /^Coming up/ })).toHaveCount(0);
  await kit.getByRole('button', { name: 'Overdue (2)' }).click();
  await expect(kit.getByRole('button', { name: 'Overdue (2)' })).toHaveAttribute('aria-expanded', 'false');
  await expect(kit.getByRole('link', { name: 'Open SYN-REC-0101' })).toBeHidden();
  // Arrow keys move and choose; the second tab is a flat list.
  await tabs.getByRole('tab', { name: 'My work queue' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'My records' })).toBeFocused();
  await expect(kit.getByRole('tabpanel').getByRole('listitem')).toHaveCount(4);
  await axeOn(page, '#kit-queue');
});

test('right-rail cards: week, donut, alerts, recent, timeline and links', async ({ page }) => {
  const kit = page.locator('#kit-rail');
  const range = kit.locator('.range');
  await expect(range).toHaveText(/Nov 2 – Nov 8, 2026/);
  await expect(kit.locator('[aria-current="date"]')).toHaveCount(1);
  // Increment 261: the arrows' names never match a lookup of a page's Next or Previous buttons.
  await expect(kit.getByRole('button', { name: 'Next' })).toHaveCount(0);
  await expect(kit.getByRole('button', { name: 'Previous' })).toHaveCount(0);
  await expect(kit.getByRole('button', { name: 'Show the week before' })).toBeVisible();
  await kit.getByRole('button', { name: 'Show the week after' }).click();
  await expect(range).toHaveText(/Nov 9 – Nov 15, 2026/);
  await expect(
    kit.getByRole('list', { name: 'Workload summary: 12 Total tasks' }).getByRole('listitem'),
  ).toHaveCount(3);
  // An empty alerts card and an empty links card draw nothing.
  await expect(kit.getByRole('heading', { name: /^Priority alerts/ })).toHaveCount(1);
  await expect(kit.getByRole('link', { name: /Immediate response criteria/ })).toBeVisible();
  await expect(kit.getByRole('link', { name: 'All records' })).toBeVisible();
  await expect(kit.getByRole('link', { name: 'SYN-REC-0102' })).toBeVisible();
  await expect(kit.getByText('Submitted for approval')).toBeVisible();
  await expect(kit.getByRole('heading', { name: 'Useful links' })).toHaveCount(1);
  await expect(kit.getByRole('link', { name: 'Training (opens in a new tab)' })).toHaveAttribute(
    'href',
    'https://example.org/training',
  );
  await axeOn(page, '#kit-rail');
});

test('record header with the accent, numbered steps and the section band', async ({ page }) => {
  const kit = page.locator('#kit-record');
  const header = kit.getByRole('region', { name: 'Record SYN-REC-0101' });
  for (const fact of ['Received', 'Worker', 'Jurisdiction', 'Decided by'])
    await expect(header.getByText(fact, { exact: true })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Print' })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Open the record' })).toBeVisible();
  await expect(kit.getByRole('navigation', { name: 'Example steps' })).toBeVisible();
  await expect(kit.getByRole('heading', { level: 3, name: 'Details' })).toBeVisible();
  await axeOn(page, '#kit-record');
});

test('the whole kit in all seven themes, dark and high contrast included', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'the themes are checked once, at 1440px');
  test.setTimeout(180_000);
  for (const theme of ['blue', 'green', 'orange', 'north', 'light', 'dark', 'contrast']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    const results = await new AxeBuilder({ page })
      .include('ccwis-example-look-kit')
      .withTags([...WCAG_TAGS])
      .analyze();
    expect(results.violations, `theme ${theme}`).toEqual([]);
  }
});

test('illustrations are decorative; the empty state speaks in words', async ({ page }) => {
  const kit = page.locator('#kit-art');
  await expect(kit.locator('ds-illustration')).toHaveCount(5);
  for (const art of await kit.locator('ds-illustration').all())
    await expect(art).toHaveAttribute('aria-hidden', 'true');
  await expect(kit.getByText('No records match')).toBeVisible();
  await expect(kit.getByRole('button', { name: 'Clear the filters' })).toBeVisible();
  await axeOn(page, '#kit-art');
});
