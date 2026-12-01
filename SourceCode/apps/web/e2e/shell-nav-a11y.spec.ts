import { expect, test, type Page } from '@playwright/test';
import { SESSION } from './fixtures-session';
import { CASE, REPORT_DRAFT } from './fixtures-cps-ir';
import { IVE_ROW } from './fixtures-ive';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 195: the compact header and the grouped main navigation. Increment 199: the main
 * navigation is the LEFT side navigation (labelled sections, collapsible to an icon rail, remembered
 * per user; collapsed by itself on record pages and tablet widths); on phones one Menu button in
 * the header opens it as a modal dialog. Every destination stays reachable for the same permissions.
 */
const ALL = { ...SESSION, permissions: { ...SESSION.permissions, 'search.global.read': 'read' } };
const DESTINATIONS = [
  'Workspace',
  // Increment 224: the Intake sub-items (the report list and its tabs, New report).
  'My reports',
  'Waiting for screening',
  'Report list',
  'Create report',
  'Search',
  'My cases',
  'CPS cases',
  'Service cases',
  'IV-E eligibility',
  'Payments',
  'Credit checks',
  'ICPC',
  'AFCARS',
  'NYTD',
  'QA reviews',
  'Approvals',
  'Workload',
  'Administration',
];
/** The labelled sections (groups with two or more destinations for this user). */
const SECTIONS: Record<string, string[]> = {
  Intake: ['My reports', 'Waiting for screening', 'Report list', 'Create report'],
  // Mockups 2026-11-06: My cases (the assigned case lists) under Cases; Approvals and Workload
  // are destinations of their own.
  Cases: ['My cases', 'CPS cases', 'Service cases'],
  'Eligibility & finance': ['IV-E eligibility', 'Payments', 'Credit checks'],
  Reporting: ['AFCARS', 'NYTD', 'QA reviews'],
};
/** An intake worker: one destination in each of their groups, so there are no section labels. */
const INTAKE = {
  ...SESSION,
  userId: 'syn-user-0002',
  displayName: 'SYN Intake Worker',
  permissions: {
    'platform.session.read': 'read',
    'workflow.queue.read': 'read',
    'intake.report.read': 'read',
    'investigation.case.read': 'read',
  },
};

async function signIn(page: Page, session: unknown): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/platform/session', (r) => r.fulfill({ json: session }));
}
const width = (page: Page): number => page.viewportSize()?.width ?? 1280;
const isPhone = (page: Page): boolean => width(page) < 768;
const isTablet = (page: Page): boolean => width(page) >= 768 && width(page) < 1280;
const main = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const collapse = (page: Page) => page.getByRole('button', { name: /^(Collapse|Expand) navigation$/ });
const RECORD = `/app/investigation/cases/${CASE.id}`;
/** Increment 224: open every expandable group of the side navigation (a disclosure button each). */
async function openGroups(page: Page): Promise<void> {
  for (const section of Object.keys(SECTIONS)) {
    const toggle = main(page).getByRole('button', { name: section, exact: true });
    // The icon rail (tablets) has no groups to open: every link is already in view.
    if (!(await toggle.isVisible())) continue;
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
}

test('the header is one compact bar with the same tools, and no navigation band', async ({ page }) => {
  await signIn(page, ALL);
  await page.goto('/app/home');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('note')).toContainText('Synthetic data only');
  const header = page.getByRole('banner');
  for (const name of ['Contact Support', 'Help', 'Notifications, 1 unread', 'SYN Admin One'])
    await expect(header.getByRole('button', { name })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Switch module' })).toHaveCount(0);
  await expect(header.getByRole('link', { name: 'My due dates' })).toBeVisible();
  await expect(header.getByRole('searchbox', { name: 'Search all records' })).toBeVisible();
  // Every header tool is inside the window (none falls off the right edge).
  for (const tool of await header.getByRole('button').all()) {
    if (!(await tool.isVisible())) continue;
    const box = await tool.boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width(page) + 1);
  }
  // No navigation inside the header (only the phone Menu button), and none above the content.
  await expect(header.getByRole('navigation')).toHaveCount(0);
  const box = await header.boundingBox();
  // One 56px bar from 1024px; below it the search box takes a second row.
  expect(box?.height ?? 0).toBeLessThanOrEqual(width(page) < 1024 ? 112 : 60);
  await expectAccessible(page);
});

test('the left navigation: sections, the current page, every destination', async ({ page }) => {
  test.skip(isPhone(page), 'the side navigation shows from 48rem');
  await signIn(page, ALL);
  await page.goto('/app/home');
  const nav = main(page);
  const navBox = await nav.boundingBox();
  const mainBox = await page.getByRole('main').boundingBox();
  // LEFT of the working area, below the header.
  expect((navBox?.x ?? 99) + (navBox?.width ?? 0)).toBeLessThanOrEqual((mainBox?.x ?? 0) + 1);
  await expect(nav.getByRole('link', { name: 'Workspace' })).toHaveAttribute('aria-current', 'page');
  await openGroups(page);
  for (const name of DESTINATIONS) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  for (const [section, items] of Object.entries(SECTIONS)) {
    const list = nav.getByRole('list', { name: section });
    for (const name of items) await expect(list.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expectAccessible(page);

  // Choosing a destination goes there and marks it.
  await nav.getByRole('link', { name: 'QA reviews' }).click();
  await expect(page).toHaveURL(/\/app\/reporting\/qa$/);
  await expect(nav.getByRole('link', { name: 'QA reviews' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Workspace' })).not.toHaveAttribute('aria-current', 'page');
});

test('collapses to icons with names and tooltips; the choice is remembered per user', async ({ page }) => {
  test.skip(isPhone(page) || isTablet(page), 'remembered on wide screens; tablets collapse by themselves');
  await signIn(page, ALL);
  await page.goto('/app/home');
  const nav = main(page);
  const button = collapse(page);
  await expect(button).toHaveAccessibleName('Collapse navigation');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(button).toHaveAttribute('aria-controls', 'side-nav-links');
  const wide = (await nav.boundingBox())?.width ?? 0;
  await openGroups(page);
  await expect(nav.getByText('Payments', { exact: true })).toBeVisible();

  await button.click();
  await expect(button).toHaveAccessibleName('Expand navigation');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  expect((await nav.boundingBox())?.width ?? 0).toBeLessThan(Math.min(wide, 90));
  // Icons only: the words are visually hidden (clipped) but every link keeps its name.
  for (const name of DESTINATIONS) {
    const link = nav.getByRole('link', { name, exact: true });
    await expect(link).toBeVisible();
    expect((await link.boundingBox())?.width ?? 99).toBeLessThanOrEqual(48);
  }
  // A tooltip names the link on hover and on keyboard focus; Escape dismisses it.
  await nav.getByRole('link', { name: 'Payments' }).hover();
  await expect(page.locator('.tip')).toHaveText('Payments');
  // Moving the pointer away hides it; then keyboard focus shows it.
  await page.getByRole('heading', { level: 1 }).hover();
  await expect(page.locator('.tip')).toHaveCount(0);
  await nav.getByRole('link', { name: 'NYTD' }).focus();
  await expect(page.locator('.tip')).toHaveText('NYTD');
  await page.keyboard.press('Escape');
  await expect(page.locator('.tip')).toHaveCount(0);
  await expectAccessible(page);

  // Remembered for this user after a reload, in storage keyed by the user id.
  await page.reload();
  await expect(collapse(page)).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => localStorage.getItem('ccwis.layout.syn-user-0001.nav-collapsed'))).toBe(
    'true',
  );
  // Another user on the same browser starts expanded.
  await page.route('**/api/v1/platform/session', (r) => r.fulfill({ json: INTAKE }));
  await page.reload();
  await expect(collapse(page)).toHaveAttribute('aria-expanded', 'true');
});

test('works without browser storage', async ({ page }) => {
  test.skip(isPhone(page) || isTablet(page), 'remembered on wide screens only');
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('storage blocked');
      },
    });
  });
  await signIn(page, ALL);
  await page.goto('/app/home');
  await collapse(page).click();
  await expect(collapse(page)).toHaveAttribute('aria-expanded', 'false');
  await collapse(page).click();
  await expect(collapse(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(main(page).getByRole('link', { name: 'Workspace' })).toBeVisible();
});

test('collapses by itself on record pages and tablets; the user can still expand it', async ({ page }) => {
  test.skip(isPhone(page), 'the side navigation shows from 48rem');
  await signIn(page, ALL);
  await page.goto('/app/home');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(collapse(page)).toHaveAttribute('aria-expanded', isTablet(page) ? 'false' : 'true');

  await page.goto(RECORD);
  await expect(
    page
      .getByRole('complementary', { name: 'Case at a glance' })
      .or(page.getByRole('button', { name: 'Show case at a glance' })),
  ).toBeVisible();
  await expect(collapse(page)).toHaveAttribute('aria-expanded', 'false');
  const nav = main(page);
  await expect(nav.getByRole('link', { name: 'CPS cases' })).toHaveAttribute('aria-current', 'page');
  await expectAccessible(page);
  await collapse(page).click();
  await expect(collapse(page)).toHaveAttribute('aria-expanded', 'true');
  // Expanded: the links show their words again.
  expect((await nav.getByRole('link', { name: 'Workspace' }).boundingBox())?.width ?? 0).toBeGreaterThan(100);
  // The section menu sits at the left edge of the centre area, right of the app navigation.
  const navBox = await nav.boundingBox();
  const menuBox = await page.getByRole('tablist').first().boundingBox();
  expect(menuBox?.x ?? 0).toBeGreaterThanOrEqual((navBox?.x ?? 0) + (navBox?.width ?? 0));
  // Expanding there is for the moment: it does not change the remembered choice.
  expect(
    await page.evaluate(() => localStorage.getItem('ccwis.layout.syn-user-0001.nav-collapsed')),
  ).toBeNull();
});

test('a role with one destination per group sees plain links, no section labels', async ({ page }) => {
  test.skip(isPhone(page), 'the side navigation shows from 48rem');
  await signIn(page, INTAKE);
  await page.goto('/app/home');
  const nav = main(page);
  for (const name of ['Workspace', 'Intake', 'CPS cases'])
    await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  await expect(nav.getByRole('link')).toHaveCount(3);
  await expect(nav.getByRole('list', { name: 'Cases' })).toHaveCount(0);
  for (const name of ['Search', 'Payments', 'Administration'])
    await expect(nav.getByRole('link', { name })).toHaveCount(0);
  await expectAccessible(page);
});

test('phones: the Menu button opens every destination in a dialog; focus stays and returns', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'the Menu button shows below 48rem');
  await signIn(page, ALL);
  await page.goto('/app/investigation');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // No side navigation on a phone.
  await expect(main(page)).toBeHidden();
  const menu = page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  const dialog = page.getByRole('dialog', { name: 'Menu' });
  await expect(dialog).toBeVisible();
  const nav = dialog.getByRole('navigation', { name: 'Main' });
  for (const name of DESTINATIONS) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  await expect(nav.getByRole('list', { name: 'Reporting' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'CPS cases' })).toHaveAttribute('aria-current', 'page');
  await expectAccessible(page);
  // Focus is trapped: Tab through more stops than the dialog has and focus is still inside.
  for (let i = 0; i < DESTINATIONS.length + 4; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');

  // The Close button closes it too.
  await menu.click();
  await dialog.getByRole('button', { name: 'Close menu' }).click();
  await expect(dialog).toBeHidden();
  await expect(menu).toBeFocused();

  await menu.click();
  await nav.getByRole('link', { name: 'Workload' }).click();
  await expect(page).toHaveURL(/\/app\/work\/workload$/);
  await expect(dialog).toBeHidden();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});

test('the right rail collapses and expands; remembered per user on wide screens', async ({ page }) => {
  await signIn(page, ALL);
  await page.goto(RECORD);
  const rail = page.getByRole('complementary', { name: 'Case at a glance' });
  const show = page.getByRole('button', { name: 'Show case at a glance' });
  const hide = page.getByRole('button', { name: 'Hide case at a glance' });
  await expect(show.or(hide)).toBeVisible();
  if (isTablet(page)) {
    // Collapsed by itself at tablet widths, so the case keeps its working width.
    await expect(rail).toBeHidden();
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    const centre = await page.locator('ds-record-layout .main').boundingBox();
    expect(centre?.width ?? 0).toBeGreaterThan(560);
    await show.click();
  }
  await expect(rail).toBeVisible();
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await expect(hide).toHaveAttribute('aria-controls', (await rail.getAttribute('id')) ?? 'missing');
  await expectAccessible(page);
  await hide.click();
  await expect(rail).toBeHidden();
  await expect(show).toBeFocused();
  await expectAccessible(page);
  if (width(page) >= 1280) {
    // Remembered for this user on wide screens.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Show case at a glance' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(await page.evaluate(() => localStorage.getItem('ccwis.layout.syn-user-0001.rail-open'))).toBe(
      'false',
    );
  }
});

test('the record section menu collapses to icons and marks; tabs work the same; remembered', async ({
  page,
}) => {
  test.skip(width(page) < 1024, 'the section menu is a column beside the content from 64rem');
  await signIn(page, ALL);
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=people`);
  const toggle = page.getByRole('button', { name: /^(Collapse|Expand) section menu$/ });
  await expect(toggle).toHaveAccessibleName('Collapse section menu');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const tablist = page.getByRole('tablist', { name: 'Intake sections' });
  const controls = (await toggle.getAttribute('aria-controls')) ?? 'missing';
  await expect(page.locator(`#${controls}`).getByRole('tablist')).toHaveCount(1);
  const tabs = tablist.getByRole('tab');
  const count = await tabs.count();
  const done = await tablist.locator('.marks .done').count();
  expect(done).toBeGreaterThan(0);
  const people = tablist.getByRole('tab', { name: /Persons involved/ });
  await expect(people).toHaveAttribute('aria-selected', 'true');
  await expectAccessible(page);

  await toggle.click();
  await expect(toggle).toHaveAccessibleName('Expand section menu');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  // A narrow column; every tab keeps its name, its selection and its complete mark.
  expect((await tablist.boundingBox())?.width ?? 99).toBeLessThanOrEqual(64);
  await expect(tabs).toHaveCount(count);
  await expect(people).toHaveAttribute('aria-selected', 'true');
  await expect(tablist.locator('.marks .done')).toHaveCount(done);
  await expect(tablist.getByRole('tab', { name: 'Report details', exact: true })).toHaveAccessibleDescription(
    'Complete.',
  );
  // The name shows as a tooltip on hover; Escape dismisses it.
  const label = people.locator('.label');
  await expect(label).toHaveCSS('opacity', '0');
  await people.hover();
  await expect(label).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(label).toHaveCSS('opacity', '0');
  await expectAccessible(page);
  // WAI-ARIA tabs as before: arrow keys move to the next section.
  await people.focus();
  await page.keyboard.press('ArrowDown');
  const next = tablist.getByRole('tab', { name: /^Relationships/ });
  await expect(next).toHaveAttribute('aria-selected', 'true');
  await expect(next).toBeFocused();

  // Remembered for this user.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Expand section menu' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(await page.evaluate(() => localStorage.getItem('ccwis.layout.syn-user-0001.menu-collapsed'))).toBe(
    'true',
  );
});

test('section links of a one-page record collapse the same way', async ({ page }) => {
  test.skip(width(page) < 1024, 'the section menu is a column beside the content from 64rem');
  await signIn(page, ALL);
  await page.goto(`/app/eligibility/determinations/${IVE_ROW.id}`);
  const nav = page.getByRole('navigation', { name: 'Determination sections' });
  const first = nav.getByRole('button').first();
  const name = (await first.textContent())?.replace(/^\s*\d+\s*/, '').trim() ?? '';
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Collapse section menu' }).click();
  expect((await nav.boundingBox())?.width ?? 99).toBeLessThanOrEqual(64);
  await expect(first).toHaveAccessibleName(name);
  await first.hover();
  await expect(first.locator('.label')).toHaveCSS('opacity', '1');
  await expectAccessible(page);
});

test('increment 224: the navy header, Ctrl+K, the Intake sub-items and Quick actions', async ({ page }) => {
  await signIn(page, ALL);
  await page.goto('/app/home');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const header = page.getByRole('banner');
  await expect(header.getByRole('img', { name: 'CCWIS, Child Welfare Information System' })).toBeVisible();
  // Ctrl+K (Cmd+K on a Mac) focuses the header search box.
  const box = header.getByRole('searchbox', { name: 'Search all records' });
  await expect(box).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K');
  await page.keyboard.press('Control+k');
  await expect(box).toBeFocused();
  test.skip(isPhone(page) || isTablet(page), 'the expanded side navigation shows from 80rem');
  const nav = main(page);
  // Intake is an expandable item: closed away from intake pages, Enter opens it, links go to the tabs.
  const intake = nav.getByRole('button', { name: 'Intake', exact: true });
  await expect(intake).toHaveAttribute('aria-expanded', 'false');
  await intake.focus();
  await page.keyboard.press('Enter');
  await expect(intake).toHaveAttribute('aria-expanded', 'true');
  await nav.getByRole('link', { name: 'My reports', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/intake\?scope=mine$/);
  // Exactly one current page: the tab's sub-item, not the list.
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(nav.getByRole('link', { name: 'My reports', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(intake).toHaveAttribute('aria-expanded', 'true');
  // Quick actions: a collapsible card of shortcuts, outside the Main navigation.
  const quick = page.getByRole('region', { name: 'Quick actions' });
  const toggle = quick.getByRole('button', { name: 'Quick actions' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  for (const name of ['Create intake report', 'Search person', 'Search case', 'Search reports'])
    await expect(quick.getByRole('link', { name })).toBeVisible();
  await expectAccessible(page);
  await quick.getByRole('link', { name: 'Search person' }).click();
  await expect(page).toHaveURL(/\/app\/search\?type=person$/);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(quick.getByRole('link', { name: 'Search person' })).toBeHidden();
});
