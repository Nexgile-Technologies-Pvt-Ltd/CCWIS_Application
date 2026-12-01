import { expect, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { SESSION } from './fixtures-session';
import { mockApi } from './mock-api';

/**
 * Increment 262: the tenant branding setting. The agency's logo at the top left after sign-in, in place of the CCWIS mark,
 * 48px high, with its alt text; the agency name when no logo is set; the administrator's
 * Branding page. Synthetic logo: a plain SVG shape, no agency's artwork.
 */
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="32" viewBox="0 0 160 32"><rect width="160" height="32" rx="6" fill="#ffffff"/><circle cx="16" cy="16" r="10" fill="#1a7f64"/></svg>`;
const LOGO = `data:image/svg+xml;base64,${Buffer.from(SVG).toString('base64')}`;

async function withBranding(page: import('@playwright/test').Page, branding: unknown, extra = {}) {
  await page.route('**/api/v1/platform/session', (route) =>
    route.fulfill({
      json: {
        ...SESSION,
        permissions: { ...SESSION.permissions, 'platform.branding.manage': 'use', ...extra },
        branding,
      },
    }),
  );
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('the agency logo replaces the CCWIS mark at the top left, 48px high, with its alt text (increment 262)', async ({
  page,
}, testInfo) => {
  await withBranding(page, { logo: LOGO, logoAlt: 'SYN Department of Family Services' });
  await page.goto('/app/home');
  const banner = page.getByRole('banner');
  const logo = banner.getByRole('img', { name: 'SYN Department of Family Services' });
  // On every screen size, phones included: the logo takes the CCWIS mark's place.
  await expect(logo).toBeVisible();
  await expect(banner.getByRole('img', { name: 'CCWIS, Child Welfare Information System' })).toHaveCount(0);
  await expect(banner.getByText('Child Welfare Information System')).toHaveCount(0);
  await expect(banner.getByRole('link', { name: 'SYN Department of Family Services' })).toHaveAttribute(
    'href',
    '/app/home',
  );
  const box = await logo.boundingBox();
  expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(46);
  expect(Math.round(box?.height ?? 0)).toBeLessThanOrEqual(50);
  expect(box?.x ?? 999).toBeLessThan(400);
  await expect(banner.getByText(SESSION.agencyName, { exact: true })).toHaveCount(0);
  // PO 2026-11-11: the agency's name in words beside the logo from tablet width up (the logo's own
  // lettering is too small to read) from 1280px; tablets and phones keep the logo alone. Screen readers
  // read the alt text once.
  const words = banner.locator('.agency-brand-name');
  await (testInfo.project.name === 'desktop'
    ? expect(words).toHaveText('SYN Department of Family Services')
    : expect(words).toBeHidden());
  await expect(words).toHaveAttribute('aria-hidden', 'true');
  await expectAccessible(page);
});

// Set BRAND_SHOT_LOGO (an image file outside the repository) and MO_SHOTS (a folder) to save the
// header with a real agency logo on the desktop, e.g. for the product owner's review.
test('header screenshot with a supplied logo (only when BRAND_SHOT_LOGO is set)', async ({
  page,
}, testInfo) => {
  const file = process.env['BRAND_SHOT_LOGO'];
  const dir = process.env['MO_SHOTS'];
  test.skip(!file || !dir || testInfo.project.name !== 'desktop', 'set BRAND_SHOT_LOGO and MO_SHOTS');
  const { readFileSync, mkdirSync } = await import('node:fs');
  const logo = `data:image/png;base64,${readFileSync(file!).toString('base64')}`;
  await withBranding(page, { logo, logoAlt: process.env['BRAND_SHOT_ALT'] ?? 'Agency' });
  await page.goto('/app/home');
  await expect(page.getByRole('banner').locator('.agency-brand-name')).toBeVisible();
  mkdirSync(dir!, { recursive: true });
  await page.getByRole('banner').screenshot({ path: `${dir}/header-brand.png` });
});

test('without a logo the header shows the agency name (increment 262)', async ({ page }, testInfo) => {
  await withBranding(page, { logo: null, logoAlt: SESSION.agencyName });
  await page.goto('/app/home');
  const banner = page.getByRole('banner');
  const name = banner.getByText(SESSION.agencyName, { exact: true });
  await (testInfo.project.name.startsWith('mobile') ? expect(name).toBeHidden() : expect(name).toBeVisible());
  // The CCWIS mark stays when no logo is set.
  await expect(banner.getByRole('img', { name: 'CCWIS, Child Welfare Information System' })).toBeVisible();
  await expectAccessible(page);
});

test('the administrator uploads, previews and saves the logo (increment 262)', async ({ page }) => {
  await withBranding(page, { logo: null, logoAlt: SESSION.agencyName });
  const saved: unknown[] = [];
  await page.route('**/api/v1/platform/branding', (route) => {
    saved.push(route.request().postDataJSON());
    return route.fulfill({ json: { logo: LOGO, logoAlt: 'SYN Department of Family Services' } });
  });
  await page.goto('/app/admin');
  await page.getByRole('link', { name: 'Branding' }).click();
  await expect(page.getByRole('heading', { name: 'Branding', level: 1 })).toBeVisible();
  await expect(page.getByText('No logo: the header shows the CCWIS logo and the agency name.')).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Logo image').setInputFiles({
    name: 'syn-logo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(SVG),
  });
  await page.getByLabel('Alt text').fill('SYN Department of Family Services');
  await expect(
    page.locator('.preview').getByRole('img', { name: 'SYN Department of Family Services' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  expect(saved).toEqual([{ logo: LOGO, logoAlt: 'SYN Department of Family Services' }]);
  await expectAccessible(page);
});

test('a file that is not an image, or too large, is refused before upload (increment 262)', async ({
  page,
}) => {
  await withBranding(page, { logo: null, logoAlt: SESSION.agencyName });
  await page.goto('/app/admin/branding');
  await page.getByLabel('Logo image').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('SYN'),
  });
  await expect(page.getByText('Choose a PNG, JPEG, WebP or SVG image of at most 64 KB.')).toBeVisible();
  await expectAccessible(page);
});

test('a user without the branding permission does not see the Branding card', async ({ page }) => {
  await page.goto('/app/admin');
  await expect(page.getByRole('link', { name: 'Organisation units' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Branding' })).toHaveCount(0);
});
