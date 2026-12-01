import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { INTAKE_RECORD, INTAKE_ROWS, mockIntakeWorker, USEFUL_LINKS } from './fixtures-intake-224';
import { showRail } from './rail';

/**
 * Increment 224 (intake redesign, docs/design/intake-mockups-2026-11-05.md screens 2 and 3): the
 * intake report list (large figures, status tiles, the grid with pills and filters, the rail) and
 * a decided report (breadcrumb, header card with the accent, facts strip, section card, rail).
 * Desktop runs at 1440px; tablets at 1024 and 768; the phone at 390. Synthetic data only.
 */
async function wide(page: Page): Promise<void> {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
}

test('the intake report list: figures, status tiles, grid and rail', async ({ page }) => {
  await wide(page);
  await mockIntakeWorker(page, USEFUL_LINKS);
  await page.goto('/app/intake');
  await expect(page.getByRole('heading', { level: 1, name: 'Intake' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'My reports' })).toHaveAttribute('aria-selected', 'true');
  const glance = page.getByRole('group', { name: 'This list at a glance' });
  for (const name of [
    'Decision past due',
    'Decision due within a day',
    'Immediate response',
    'Have prior reports',
  ])
    await expect(glance.getByText(name, { exact: true })).toBeVisible();
  const tiles = page.getByRole('group', { name: 'Reports summary' });
  await expect(tiles.getByRole('button')).toHaveCount(6);
  await expect(tiles.getByRole('button', { name: /^Drafts 7/ })).toBeVisible();
  // The grid keeps its tools; status and response read as pills.
  await expect(page.getByRole('columnheader', { name: /Time left/ })).toBeVisible();
  // Unified pass (U-GRID): the column filters sit behind the grid's Filters button.
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Filters', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(page.getByRole('textbox', { name: 'Filter Status' })).toBeVisible();
  await expect(page.locator('td .pill', { hasText: 'Immediate' })).toHaveCount(1);
  await expectAccessible(page);

  // The tab is in the address, so the left navigation can mark it.
  await page.getByRole('tab', { name: 'All recent' }).click();
  await expect(page).toHaveURL(/\/app\/intake\?scope=recent$/);
  await expect(page.getByRole('tab', { name: 'All recent' })).toHaveAttribute('aria-selected', 'true');

  await showRail(page, 'Intake at a glance');
  const rail = page.getByRole('complementary', { name: 'Intake at a glance' });
  const legend = rail.getByRole('list', { name: `Reports by status: ${INTAKE_ROWS.length} Total reports` });
  await expect(legend.getByRole('listitem').first()).toContainText('Draft');
  await expect(rail.getByRole('heading', { name: /^Priority alerts/ })).toBeVisible();
  await expect(rail.getByText('Immediate response criteria')).toBeVisible();
  await expect(rail.getByRole('link', { name: 'IR-26-0100', exact: true })).toBeVisible();
  await expect(rail.getByRole('link', { name: /^Forms and templates/ })).toBeVisible();
  await expectAccessible(page);
});

test('a decided report: breadcrumb, accented header card, facts, section card and rail', async ({ page }) => {
  await wide(page);
  await mockIntakeWorker(page);
  await page.goto(`/app/intake/reports/${INTAKE_RECORD.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`Report ${INTAKE_RECORD.reportNumber}`);
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(crumbs.getByRole('link', { name: 'Intake' })).toHaveAttribute('href', '/app/intake');
  const header = page.getByRole('region', { name: `Report ${INTAKE_RECORD.reportNumber}` });
  for (const fact of ['Received', 'Intake worker', 'Head of household', 'Jurisdiction', 'Decided by'])
    await expect(header.getByText(fact, { exact: true })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Print' })).toBeVisible();
  // The intake role cannot read cases (role-grants.ts), so its header offers no "Open the case".
  await expect(header.getByRole('button', { name: 'Open the case' })).toHaveCount(0);
  await expect(page.getByRole('tablist', { name: 'Intake sections' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Report details' })).toBeVisible();
  await expectAccessible(page);
  await showRail(page, 'Report at a glance');
  const rail = page.getByRole('complementary', { name: 'Report at a glance' });
  await expect(rail.getByRole('heading', { name: /^People on this report/ })).toBeVisible();
  // No Useful links configured: no card.
  await expect(page.getByRole('heading', { name: 'Useful links' })).toHaveCount(0);
  await expectAccessible(page);
});
