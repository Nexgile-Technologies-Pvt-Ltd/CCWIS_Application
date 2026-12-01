import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { mockApi } from './mock-api';
import { WCAG_TAGS } from './axe';
import { showRail } from './rail';

/**
 * Increment 192 (docs/design/ux-redesign-2026-11.md): each new design-system layout and widget on
 * the reference page, zero WCAG violations per component at desktop and 390 px. Synthetic data only.
 */
async function axeOn(page: Page, selector: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags([...WCAG_TAGS])
    .analyze();
  expect(results.violations).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.goto('/app/design-system');
  await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible();
});

test('record page layout: section menu left, content, widget rail right', async ({ page }) => {
  const rail = page.getByRole('complementary', { name: 'Case at a glance' });
  const width = page.viewportSize()?.width ?? 1280;
  const show = page.getByRole('button', { name: 'Show case at a glance' });
  const hide = page.getByRole('button', { name: 'Hide case at a glance' });
  // Increment 199: the rail has its own collapse/expand button. It is open on wide screens and
  // phones, and starts collapsed at tablet widths (768 to 1279px).
  if (width >= 1280 || width < 768) {
    await expect(hide).toHaveAttribute('aria-expanded', 'true');
  } else {
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    await expect(rail).toBeHidden();
    await show.click();
  }
  await expect(hide).toHaveAttribute('aria-controls', (await rail.getAttribute('id')) ?? 'missing');
  // It folds away and shows again.
  await hide.click();
  await expect(rail).toBeHidden();
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  await show.click();
  await expect(rail).toBeVisible();
  if (width >= 1024) {
    // Three columns: section menu left, content, rail right.
    const menuBox = await page.getByRole('navigation', { name: 'Example sections' }).boundingBox();
    const railBox = await rail.boundingBox();
    expect(railBox?.x ?? 0).toBeGreaterThan(menuBox?.x ?? 0);
  }
  await expect(rail.getByRole('list', { name: 'Example at a glance' })).toBeVisible();
  await axeOn(page, '#ds-record-layout');
});

test('KPI strip: items act or show, with words and icons', async ({ page }) => {
  await page
    .locator('#ds-kpi-strip')
    .getByRole('button', { name: /Overdue/ })
    .click();
  await expect(page.getByText('Chosen: over')).toBeVisible();
  await axeOn(page, '#ds-kpi-strip');
});

test('activity timeline: newest first, limited, more on demand', async ({ page }) => {
  const list = page.getByRole('list', { name: 'Example activity' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: 'Show 1 earlier events' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await axeOn(page, '#ds-timeline');
});

test('people widget: names, roles and a header action', async ({ page }) => {
  await expect(page.getByText('Alleged victim')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage the household' })).toBeVisible();
  await axeOn(page, '#ds-people-widget');
});

test('alerts widget: most severe first, tone spoken', async ({ page }) => {
  await expect(page.locator('#ds-alerts-widget li').first()).toContainText('Critical: Danger to worker');
  await axeOn(page, '#ds-alerts-widget');
});

test('section card: collapsible with a header action', async ({ page }) => {
  const toggle = page.getByRole('button', { name: 'Allegations' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(page.getByText('Collapsible content.')).toBeHidden();
  await axeOn(page, '#ds-section-card');
});

test('dashboard grid with the due strip and a trend sparkline', async ({ page }) => {
  await showRail(page, 'Example trends');
  await expect(
    page.getByRole('img', { name: /Reports \(Per day, last 6 days\): from 2 to 7/ }),
  ).toBeVisible();
  await expect(page.getByRole('list', { name: 'Due in the next days' })).toContainText('Today');
  await axeOn(page, '#ds-dashboard-grid');
});

test('sticky action bar', async ({ page }) => {
  const bar = page.getByRole('region', { name: 'Example form actions' });
  await expect(bar.getByRole('button', { name: 'Submit for approval' })).toBeVisible();
  await axeOn(page, '#ds-action-bar');
});

test('checklist due states: each in words, and a label that opens its section', async ({ page }) => {
  // Increment 244: done, overdue, due soon, to do, not applicable, not tracked yet and no access.
  const list = page.locator('#ds-checklist-due');
  for (const word of [
    'Done',
    'Overdue',
    'Due soon',
    'To do',
    'Not applicable',
    'Not tracked yet',
    'No access',
  ])
    await expect(list.getByText(word, { exact: true })).toBeVisible();
  await expect(list.getByText('Was due Oct 31, 2026 · 5 days overdue')).toBeVisible();
  await list.getByRole('button', { name: 'Court order' }).click();
  await expect(list.getByText('Opened court')).toBeVisible();
  await axeOn(page, '#ds-checklist-due');
});
