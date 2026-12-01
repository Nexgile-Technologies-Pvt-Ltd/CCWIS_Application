import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { expectAccessible, WCAG_TAGS } from './axe';
import { CASE, PERSONS } from './fixtures-cps-ir';
import { NOTIFICATIONS } from './fixtures-notifications';
import { mockApi, SESSION } from './mock-api';

/**
 * Increment 256 (look kit rollout): search, notifications, page not found and the kit's two 255
 * appends on the design-system page. Search: the header drawing and New report, the found figures
 * as tinted tiles, the results grid with pills, the "no results" empty state, and the rail (the
 * user's latest notifications as recent activity). Notifications: the header drawing with the
 * preferences as the primary action, tinted tiles, priority and read pills, and the rail (a
 * priority alert that shows the unread in place, the donut by priority). Preferences: tinted tiles,
 * the banded card and the e-mail donut. Zero WCAG 2.2 AA violations at 1440, 1024, 768 and 390.
 * Synthetic data only.
 */
const WITH_SEARCH = { ...SESSION, permissions: { ...SESSION.permissions, 'search.global.read': 'read' } };
const HITS = [
  {
    type: 'person',
    id: PERSONS.child.id,
    title: `${PERSONS.child.givenName} ${PERSONS.child.familyName}`,
    summary: 'SYN-P-000101 · born 2019-03-03',
    score: 250,
    link: `/app/persons/${PERSONS.child.id}`,
  },
  {
    type: 'case',
    id: CASE.id,
    title: 'CPS-26-00101',
    summary: 'CPS case open · ir',
    score: 40,
    link: `/app/investigation/cases/${CASE.id}`,
  },
];

async function mockSearch(page: Page): Promise<void> {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/platform/session') return route.fulfill({ json: WITH_SEARCH });
    if (path !== '/search') return route.fallback();
    const type = url.searchParams.get('type');
    const hits = HITS.filter((h) => !type || h.type === type);
    return route.fulfill({ json: { available: true, hits, page: 1, pageSize: 20, hasMore: false } });
  });
}

/** The rail is collapsed by default below 80rem (increment 199); open it where it is. */
async function rail(page: Page, name: string) {
  const show = page.getByRole('button', { name: `Show ${name.toLowerCase()}` });
  if (await show.isVisible()) await show.click();
  return page.getByRole('complementary', { name });
}

test('search: header, found tiles, grid with pills and the rail', async ({ page }) => {
  await mockSearch(page);
  await page.goto('/app/search?q=SYN');
  await expect(page.getByRole('heading', { level: 1, name: 'Search' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'New report' })).toHaveAttribute('href', '/app/intake/new');
  const found = page.getByRole('group', { name: 'Found on this page' });
  await expect(found.getByText('Results on this page')).toBeVisible();
  await expect(found.getByText('People found')).toBeVisible();
  const grid = page.getByRole('table', { name: 'Search results' });
  await expect(grid.getByRole('link', { name: HITS[0]!.title })).toBeVisible();
  await expect(grid.getByText('Person', { exact: true })).toBeVisible();
  const side = await rail(page, 'Search at a glance');
  await expect(side.getByRole('heading', { name: 'Recent activity' })).toBeVisible();
  await expect(side.getByText(NOTIFICATIONS[0]!.subject)).toBeVisible();
  await expect(side.getByRole('link', { name: 'All notifications' })).toHaveAttribute(
    'href',
    '/app/notifications',
  );
  await expectAccessible(page);
});

test('search: nothing found is an empty state that offers all types again', async ({ page }) => {
  await mockSearch(page);
  await page.goto('/app/search?q=SYN&type=provider');
  await expect(page.getByText('Nothing found. Check the spelling or try the number.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Search results' })).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Show all types' }).click();
  await expect(page.getByRole('radio', { name: 'All' })).toBeChecked();
  await expect(page.getByRole('link', { name: HITS[1]!.title })).toBeVisible();
});

test('notifications: header action, tiles, pills and the rail alert that shows unread', async ({ page }) => {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await page.goto('/app/notifications');
  await expect(page.getByRole('heading', { level: 1, name: 'Notifications' })).toBeVisible();
  await expect(
    page.getByRole('group', { name: 'Inbox at a glance' }).getByText('Not yet read'),
  ).toBeVisible();
  const table = page.getByRole('table', { name: 'System alerts' });
  // The pills: the words, with the tone's icon hidden from assistive technology.
  await expect(table.locator('ds-status-chip', { hasText: 'High' })).toHaveCount(2);
  await expect(table.locator('ds-status-chip', { hasText: /^\W*Unread$/ })).toHaveCount(1);
  const side = await rail(page, 'Inbox at a glance');
  await expect(side.getByRole('heading', { name: /By priority/ })).toBeVisible();
  await expectAccessible(page);
  await side.getByRole('button', { name: /Urgent notifications not read/ }).click();
  await expect(page.getByLabel('Show')).toHaveValue('unread');
  await expect(side.getByRole('button', { name: /Urgent notifications not read/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Notification preferences' }).click();
  await expect(page).toHaveURL(/\/app\/notifications\/preferences$/);
});

test('notification preferences: tiles, the banded card and the e-mail donut', async ({ page }) => {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await page.goto('/app/notifications/preferences');
  await expect(page.getByRole('heading', { level: 1, name: 'Notification preferences' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Saved preferences at a glance' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'How you are told' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Notification types' })).toBeVisible();
  const side = await rail(page, 'Preferences at a glance');
  await expect(side.getByRole('heading', { name: /E-mail/ })).toBeVisible();
  await expectAccessible(page);
});

test('page not found: the empty-state drawing, the words and the link home', async ({ page }) => {
  await mockApi(page);
  await page.goto('/app/no-such-page');
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(page.getByText('The page you asked for does not exist or has moved.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to your home page' })).toHaveAttribute('href', '/app/home');
  await expectAccessible(page);
});

test('design system: the record header media slot and an in-place priority alert', async ({ page }) => {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await page.goto('/app/design-system');
  const header = page.locator('#kit-record').getByRole('region', { name: 'Person SYN-P-000101' });
  await expect(header.locator('ds-illustration')).toBeVisible();
  await expect(header.getByText('Person ID', { exact: true })).toBeVisible();
  const railCards = page.locator('#kit-rail');
  await railCards.getByRole('button', { name: /Missing details/ }).click();
  await expect(railCards.getByText('Chosen: missing-details (the page acts in place)')).toBeVisible();
  for (const selector of ['#kit-rail', '#kit-record']) {
    const results = await new AxeBuilder({ page })
      .include(selector)
      .withTags([...WCAG_TAGS])
      .analyze();
    expect(results.violations).toEqual([]);
  }
});
