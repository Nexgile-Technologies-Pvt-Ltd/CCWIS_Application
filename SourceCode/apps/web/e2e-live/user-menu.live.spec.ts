import { expect, test } from '@playwright/test';

/**
 * Increment 112: the user menu against the real stack. The signed-in user's name opens their roles,
 * team (from the seeded organisation units) and Sign out, which ends the session.
 * The password comes from the local, git-ignored .env (DEV_USER_PASSWORD).
 */
const PASSWORD = process.env['DEV_USER_PASSWORD'] ?? '';
const SHOTS = process.env['LIVE_SHOTS'] ?? 'test-results/live';

test('the user menu shows roles and team, and Sign out ends the session', async ({ browser }) => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto('/app/home');
    await page.locator('#username').fill('syn.caseworker');
    await page.locator('#password').fill(PASSWORD);
    await page.locator('#kc-login').click();
    await page.waitForURL(/localhost:4200\/app\//);
    const me = page.getByRole('button', { name: 'SYN Case Worker' });
    await me.click();
    const panel = page.getByRole('region', { name: 'Your account' });
    await expect(panel.getByText('Demo County › SYN CPS Team 1')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/user-menu-01-open.png` });
    // Increment 198: My profile shows the role title and what the user can access.
    await panel.getByRole('link', { name: 'My profile' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('My profile');
    await expect(page.getByRole('heading', { name: 'What you can access' })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/user-menu-02-profile.png`, fullPage: true });
    await me.click();
    await panel.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.locator('#username')).toBeVisible();
  } finally {
    await context.close();
  }
});
