import { expect, type Page, test } from '@playwright/test';
import { CASE, PERSONS, REPORT_PENDING } from './fixtures-cps-ir';
import { mockApi, SESSION } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 164 (global search): the header's search box opens the results page, which filters by
 * type and pages through the hits, all by keyboard; the text, type and page are in the address.
 * The API is mocked (the server ranks and trims the hits). Synthetic data only.
 */
const WITH_SEARCH = { ...SESSION, permissions: { ...SESSION.permissions, 'search.global.read': 'read' } };

const PERSON_HIT = {
  type: 'person',
  id: PERSONS.child.id,
  title: `${PERSONS.child.givenName} ${PERSONS.child.familyName}`,
  summary: 'SYN-P-000101 · born 2019-03-03',
  score: 250,
  link: `/app/persons/${PERSONS.child.id}`,
};
const REPORT_HIT = {
  type: 'report',
  id: REPORT_PENDING.id,
  title: 'IR-26-00002',
  summary: 'Intake submitted · received 2026-10-20',
  score: 50,
  link: `/app/intake/reports/${REPORT_PENDING.id}`,
};
const CASE_HIT = {
  type: 'case',
  id: CASE.id,
  title: 'CPS-26-00101',
  summary: 'CPS case open · ir',
  score: 40,
  link: `/app/investigation/cases/${CASE.id}`,
};

/** The search API as the server answers it: hits of the asked type, two per page. */
async function mockSearch(page: Page, seen: URLSearchParams[]): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/platform/session') return route.fulfill({ json: WITH_SEARCH });
    if (path !== '/search') return route.fallback();
    seen.push(url.searchParams);
    const type = url.searchParams.get('type');
    const all = [PERSON_HIT, REPORT_HIT, CASE_HIT].filter((h) => !type || h.type === type);
    const n = Number(url.searchParams.get('page') ?? 1);
    return route.fulfill({
      json: {
        available: true,
        hits: all.slice((n - 1) * 2, n * 2),
        page: n,
        pageSize: 2,
        hasMore: all.length > n * 2,
      },
    });
  });
}

test('the header search box opens the results page; type filters and pages work by keyboard', async ({
  page,
}) => {
  const seen: URLSearchParams[] = [];
  await mockSearch(page, seen);
  await page.goto('/app/home');
  // The workspace finishes its own start-up navigation first.
  await page.waitForLoadState('networkidle');
  const box = page.getByRole('searchbox', { name: 'Search all records' });
  await box.fill(PERSONS.child.familyName);
  await box.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/app/search\\?q=${PERSONS.child.familyName}`));
  await expect(page.getByRole('link', { name: PERSON_HIT.title })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Name or number' })).toHaveValue(PERSONS.child.familyName);
  await expect(page.getByRole('status').filter({ hasText: 'results on page 1' })).toHaveCount(1);
  await expectAccessible(page);

  // Next page by keyboard.
  const next = page
    .getByRole('navigation', { name: 'Search result pages' })
    .getByRole('button', { name: 'Next page' });
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: CASE_HIT.title })).toBeVisible();
  await expect(page).toHaveURL(/page=2/);
  await expect(next).toBeDisabled();
  await expectAccessible(page);

  // The Cases filter, chosen with the keyboard, asks the server for cases only and goes back to page 1.
  const show = page.getByRole('group', { name: 'Show' });
  await show.getByRole('radio', { name: 'Cases' }).focus();
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/type=case/);
  await expect(page.getByRole('link', { name: CASE_HIT.title })).toBeVisible();
  await expect(page.getByRole('link', { name: PERSON_HIT.title })).toHaveCount(0);
  expect(seen.at(-1)?.get('type')).toBe('case');
  expect(seen.at(-1)?.get('page')).toBe('1');
  await expectAccessible(page);
});

test('a results address opens the same results, and nothing found says so', async ({ page }) => {
  const seen: URLSearchParams[] = [];
  await mockSearch(page, seen);
  await page.goto('/app/search?q=IR-26&type=report');
  await expect(page.getByRole('radio', { name: 'Intakes' })).toBeChecked();
  await expect(page.getByRole('link', { name: REPORT_HIT.title })).toBeVisible();
  await page.getByRole('radio', { name: 'Providers' }).check();
  await expect(page.getByText('Nothing found. Check the spelling or try the number.')).toBeVisible();
  await expectAccessible(page);
});
