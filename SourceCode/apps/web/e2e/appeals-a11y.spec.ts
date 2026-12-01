import { expect, type Page, test } from '@playwright/test';
import { APPEAL_CASE, APPEAL_CODES, APPEAL_FORMS } from './fixtures-appeals';
import { mockApi, SESSION } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 172 (CJAMS CPS-IR "Appeal and Expungement"): the appeal worker's grid per allegation,
 * the stage forms, Finalize and Expunge panels, closing the appeal; and "Show expunged cases" in
 * search for holders of investigation.expunged.read only. Zero WCAG 2.1 AA violations. The API is
 * mocked (commands are covered by the API tests). Synthetic data only.
 */
async function mockAppeals(page: Page, session: unknown = SESSION, seen: URLSearchParams[] = []) {
  await mockApi(page);
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/platform/session') return route.fulfill({ json: session });
    if (path === `/investigation/cases/${APPEAL_CASE.id}`) return route.fulfill({ json: APPEAL_CASE });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path);
    if (code && APPEAL_CODES[code[1]!]) return route.fulfill({ json: APPEAL_CODES[code[1]!] });
    const form = /^\/work\/forms\/(.+)$/.exec(path);
    if (form && APPEAL_FORMS[form[1]!]) return route.fulfill({ json: APPEAL_FORMS[form[1]!] });
    if (path === '/search') {
      seen.push(url.searchParams);
      return route.fulfill({ json: { available: true, hits: [], page: 1, pageSize: 20, hasMore: false } });
    }
    return route.fallback();
  });
}

const openAppealTab = async (page: Page) => {
  await page.goto(`/app/investigation/cases/${APPEAL_CASE.id}`);
  await page.getByRole('tab', { name: 'Appeal', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Findings by allegation' })).toBeVisible();
};

test('the appeal grid shows each allegation’s investigation, modified and appealed findings', async ({
  page,
}) => {
  await mockAppeals(page);
  await openAppealTab(page);
  for (const name of ['Investigation Findings', 'Modified Findings', 'Appealed Findings', 'Approval Status'])
    await expect(page.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Indicated', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Unsubstantiated', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Close the appeal' })).toBeVisible();
  await expectAccessible(page);
});

test('Appeal opens the configured stages, the recorded one filled in', async ({ page }) => {
  await mockAppeals(page);
  await openAppealTab(page);
  await page.getByRole('button', { name: 'Appeal', exact: true }).click();
  await expect(page.getByText('Supervisory Conference', { exact: true })).toBeVisible();
  await expect(page.getByText(/Highest state court/)).toBeVisible();
  await expect(page.getByLabel('Scheduled Hearing Date')).toHaveValue('2026-10-20');
  await expect(page.getByRole('button', { name: 'Save appeal' }).first()).toBeVisible();
  await expectAccessible(page);
});

test('Finalize and Expunge panels', async ({ page }) => {
  await mockAppeals(page);
  await openAppealTab(page);
  await page.getByRole('button', { name: 'Finalize', exact: true }).click();
  await expect(page.getByLabel('Final Finding')).toHaveValue('unsubstantiated');
  await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Expunge', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Change finding to indicated unnamed' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Do not expunge' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Change finding to indicated unnamed' }).check();
  await expect(page.getByRole('status').filter({ hasText: 'unnamed person' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Manual Expungement Complete' })).toBeVisible();
  await expectAccessible(page);
});

test('"Show expunged cases" only for holders of the expunged read, and sent to the server', async ({
  page,
}) => {
  const special = {
    ...SESSION,
    permissions: {
      ...SESSION.permissions,
      'search.global.read': 'read',
      'investigation.expunged.read': 'use',
    },
  };
  const seen: URLSearchParams[] = [];
  await mockAppeals(page, special, seen);
  await page.goto('/app/search?q=Syntest');
  const box = page.getByRole('checkbox', { name: 'Show expunged cases' });
  await expect(box).toBeVisible();
  await box.check();
  await expect(page).toHaveURL(/expunged=true/);
  await expect.poll(() => seen.some((p) => p.get('expunged') === 'true')).toBe(true);
  await expectAccessible(page);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await mockAppeals(page, {
    ...SESSION,
    permissions: { ...SESSION.permissions, 'search.global.read': 'read' },
  });
  await page.goto('/app/search?q=Syntest');
  await expect(page.getByRole('searchbox', { name: 'Name or number' })).toHaveValue('Syntest');
  await expect(page.getByRole('checkbox', { name: 'Show expunged cases' })).toHaveCount(0);
});
