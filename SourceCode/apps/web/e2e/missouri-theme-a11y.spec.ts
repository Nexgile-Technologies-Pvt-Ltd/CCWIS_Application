import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { INTAKE_RECORD, mockIntakeWorker, USEFUL_LINKS } from './fixtures-intake-224';

/**
 * Missouri RFP (2026-11-10): the Missouri colour themes, light and dark. The agency's default theme
 * (`ui.layout` default-theme, set by the Missouri pack) applies until the user picks one; the
 * user's pick wins. The Workspace and the intake list and record pass axe (WCAG 2.2 AA) in both.
 * Set MO_SHOTS to a folder to save desktop screenshots of each page. Synthetic data only.
 */
test.describe.configure({ timeout: 120_000 });

async function open(page: Page, defaultTheme: string): Promise<void> {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await mockIntakeWorker(page, USEFUL_LINKS);
  await page.route('**/api/v1/work/ui-settings', (route) =>
    route.fulfill({
      json: { sectionMenu: 'vertical', helpLinks: [], usefulLinks: USEFUL_LINKS, defaultTheme },
    }),
  );
}

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env['MO_SHOTS'];
  if (!dir || test.info().project.name !== 'desktop') return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
}

// A run with A11Y_THEME has a theme picked already, which by design wins over the agency default.
const picked = Boolean(process.env['A11Y_THEME']);

test('the agency default theme applies until the user picks one, and the pick wins', async ({ page }) => {
  test.skip(picked, 'A11Y_THEME picks a theme, which wins over the agency default');
  await open(page, 'missouri');
  await page.goto('/app/home');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'missouri');

  // CW-ASMT-012: the user menu offers the text size but no theme list.
  await page.locator('ccwis-user-menu > button').click();
  await expect(page.locator('#user-menu-panel').getByRole('group', { name: 'Text size' })).toBeVisible();
  await expect(page.locator('#user-menu-panel button[data-theme-id]')).toHaveCount(0);

  // A stored pick still wins over the agency default.
  await page.evaluate(() => window.localStorage.setItem('ccwis.theme', 'blue'));
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'blue');
});

test('an agency default the product does not ship is ignored', async ({ page }) => {
  test.skip(picked, 'A11Y_THEME picks a theme, which wins over the agency default');
  await open(page, 'neon');
  await page.goto('/app/home');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'blue');
});

for (const theme of ['missouri', 'missouri-dark']) {
  test(`${theme}: the Workspace and the intake list and record pass axe`, async ({ page }) => {
    test.skip(picked && process.env['A11Y_THEME'] !== theme, 'another theme is picked for this run');
    await open(page, theme);

    await page.goto('/app/home');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
    await shot(page, `${theme}-dashboard`);

    await page.goto('/app/intake');
    await expect(page.getByRole('heading', { level: 1, name: 'Intake' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
    await shot(page, `${theme}-intake-list`);

    await page.goto(`/app/intake/reports/${INTAKE_RECORD.id}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectAccessible(page);
    await shot(page, `${theme}-intake-report`);
  });
}
