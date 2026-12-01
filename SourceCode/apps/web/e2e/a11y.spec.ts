import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { GENERATED_SCREENS } from '../src/app/features/generated/screens.generated';
import { mockApi, PACKAGES } from './mock-api';
import { expectAccessible } from './axe';

const THEMES = ['blue', 'green', 'orange', 'north', 'light', 'dark', 'contrast', 'missouri', 'missouri-dark'];

/** Zero WCAG 2.1 AA violations is a build gate (engineering-standard §5.5, §8). */
// (expectAccessible: e2e/axe.ts)

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

for (const path of ['/app/home', '/app/admin', '/app/does-not-exist']) {
  test(`no WCAG 2.1 AA violations on ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await expectAccessible(page);
  });
}

for (const theme of THEMES) {
  test(`theme ${theme} passes colour contrast`, async ({ page }) => {
    // CW-ASMT-012: the user menu no longer offers the themes; a stored pick still applies.
    await page.addInitScript((t) => window.localStorage.setItem('ccwis.theme', t), theme);
    await page.goto('/app/admin/change-packages');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('link', { name: 'SYN case type: CPS' })).toBeVisible();
    const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(results.violations).toEqual([]);
  });
}

test('skip link moves focus to the main landmark', async ({ page }) => {
  await page.goto('/app/home');
  // The app starts after config.json is read, so wait until the shell is on the page.
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeAttached();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});

test.describe('configuration changes (admin)', () => {
  test('list shows packages with business status labels', async ({ page }) => {
    await page.goto('/app/admin/change-packages');
    await expect(page.getByRole('cell', { name: 'Waiting for approval' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Live' })).toBeVisible();
    await expectAccessible(page);
  });

  test('list explains a failure with a support reference', async ({ page }) => {
    await page.unrouteAll();
    await mockApi(page, {
      packages: {
        status: 500,
        body: { code: 'INTERNAL', message: 'x', details: [], correlationId: 'synthetic-corr-500' },
      },
    });
    await page.goto('/app/admin/change-packages');
    await expect(page.getByRole('alert')).toContainText('synthetic-corr-500');
    await expectAccessible(page);
  });

  test('detail offers approve and confirms before acting', async ({ page }) => {
    await page.goto(`/app/admin/change-packages/${PACKAGES[0]?.id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'SYN case type: CPS' })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Approve' }).click();
    const dialog = page.getByRole('dialog', { name: 'Approve' });
    await expect(dialog).toBeVisible();
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });

  test('confirming sends the command with the version it was based on', async ({ page }) => {
    await page.goto(`/app/admin/change-packages/${PACKAGES[0]?.id}`);
    await page.getByRole('button', { name: 'Approve' }).click();
    const request = page.waitForRequest(
      (r) => r.method() === 'POST' && r.url().endsWith('/transitions/approve'),
    );
    await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
    expect((await request).headers()['if-match']).toBe(String(PACKAGES[0]?.version));
    await expect(page.getByText('Approve: done.')).toBeVisible();
    await expectAccessible(page);
  });

  test('a live package shows no actions and the approver note', async ({ page }) => {
    await page.goto(`/app/admin/change-packages/${PACKAGES[1]?.id}`);
    await expect(page.getByText('Checked against the synthetic test plan')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
    await expectAccessible(page);
  });
});

test.describe('generated screens (first ten, from model2.json)', () => {
  for (const screen of GENERATED_SCREENS) {
    test(`${screen.id} renders and is accessible`, async ({ page }) => {
      await page.goto(`/app/${screen.path}`);
      await expect(page.getByRole('heading', { level: 1, name: screen.name })).toBeVisible();
      await expectAccessible(page);
    });
  }

  test('a generated form validates with the shared engine and announces the result', async ({ page }) => {
    const screen = GENERATED_SCREENS[0];
    await page.goto(`/app/${screen?.path}`);
    await page.getByRole('button', { name: screen?.actions[0] ?? 'Save' }).click();
    await expect(page.getByText('Checked, not saved')).toBeVisible();
  });
});
