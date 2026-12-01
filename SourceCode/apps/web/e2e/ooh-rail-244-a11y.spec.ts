import { expect, type Page, test } from '@playwright/test';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { OOH_SUMMARY, OOH_SUMMARY_NO_COURT, SECOND_CHILD } from './fixtures-ooh-244';
import { PERSONS } from './fixtures-cps-ir';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';
import { showRail } from './rail';

/**
 * Increment 244 (OOH-2, OOH-3, OOH-4, B6, B15): the service case's out-of-home right rail from 233's
 * summary: KPI tiles, the requirements donut, next steps, the entry, first-60-days and ongoing
 * checklists with due and overdue states, the placement, legal custody and court timeline, and the
 * child picker. "Not tracked yet" and "no access" are said as such. Below 64rem the rail drops
 * below the content. Zero WCAG 2.1 AA violations at 1440, 1024, 768 and 390. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }, info) => {
  // The desktop project checks the product owner's 1440 width.
  if (info.project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
});

const summary = async (page: Page, body: unknown = OOH_SUMMARY) => {
  const calls: string[] = [];
  await page.route('**/api/v1/casework/cases/*/out-of-home/summary', async (route) => {
    calls.push(route.request().url());
    await route.fulfill({ json: body });
  });
  return calls;
};

const openCase = async (page: Page, id = CASE_ID) => {
  await page.goto(`/app/casework/cases/${id}`);
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
  await showRail(page, 'Case at a glance');
  return page.getByRole('complementary', { name: 'Case at a glance' });
};

test('the out-of-home rail: tiles, donut, next steps, checklists and timeline from the summary', async ({
  page,
}) => {
  await summary(page);
  const rail = await openCase(page);
  const card = rail.getByRole('region', { name: 'Out-of-home care' });
  await expect(card).toBeVisible();

  const tiles = card.getByRole('list', { name: 'Out-of-home figures for Avery Testcase' });
  await expect(tiles.getByRole('listitem')).toHaveCount(5);
  await expect(tiles.getByRole('button', { name: /^Days in care 35 Removed/ })).toBeVisible();
  await expect(tiles.getByText('SYN Maple Foster Home')).toBeVisible();
  await expect(tiles.getByText('Placement · Family foster home · since Oct 2, 2026')).toBeVisible();
  await expect(tiles.getByRole('button', { name: /^Legal status Agency/ })).toBeVisible();
  await expect(
    tiles.getByRole('button', { name: /^Next hearing Nov 20, 2026 Adjudication hearing/ }),
  ).toBeVisible();
  await expect(
    tiles.getByRole('button', { name: /^Next due Oct 31, 2026 Court order · overdue/ }),
  ).toBeVisible();

  // The donut legend is the text alternative: 7 done, 2 to do, 3 overdue, 2 not tracked yet, 1 no access.
  const legend = rail.getByRole('list', { name: 'Requirements for Avery Testcase: 15 Requirements' });
  await expect(legend).toContainText('Done');
  await expect(legend).toContainText('Not tracked yet');
  await expect(legend).toContainText('No access');

  const steps = rail.getByRole('region', { name: 'Next steps' });
  await expect(steps.getByRole('listitem')).toHaveCount(3);
  await expect(steps.getByRole('listitem').first()).toContainText('Placement next step');
  await expect(steps.getByRole('listitem').first()).toContainText('Due soon');

  const entry = rail.getByRole('region', { name: 'Out-of-home entry checklist' });
  await expect(entry.getByText('5 of 9 done · 1 overdue · 1 not tracked yet · 1 no access')).toBeVisible();
  const order = entry.getByRole('listitem').filter({ hasText: 'Court order' });
  await expect(order).toContainText('Overdue');
  await expect(order).toContainText('Was due Oct 31, 2026 · 5 days overdue');
  await expect(entry.getByRole('listitem').filter({ hasText: '5-day physical' })).toContainText(
    'Not tracked yet',
  );
  await expect(entry.getByRole('listitem').filter({ hasText: 'Health information' })).toContainText(
    'No access',
  );
  await expect(entry.getByRole('listitem').filter({ hasText: 'New school' })).toContainText('Not applicable');

  const first60 = rail.getByRole('region', { name: 'First 60 days' });
  await expect(first60.getByText('Due dates count from the removal on Oct 1, 2026.')).toBeVisible();
  await expect(first60.getByRole('listitem').filter({ hasText: 'CANS out-of-home' })).toContainText(
    'Due Nov 30, 2026 · in 25 days',
  );
  // Increment 239: the Case plan tab exists once a child is removed, so the item links to it (the
  // mocked summary still reports it as not tracked).
  const plan = first60.getByRole('listitem').filter({ hasText: 'Case plan' });
  await expect(plan).toContainText('Not tracked yet');
  await expect(plan.getByRole('button')).toHaveCount(1);

  const ongoing = rail.getByRole('region', { name: 'Ongoing requirements' });
  await expect(ongoing.getByRole('listitem').filter({ hasText: 'Monthly face-to-face visit' })).toContainText(
    'Next due Nov 20, 2026',
  );
  await expect(ongoing.getByRole('listitem').filter({ hasText: 'Contact with parents' })).toContainText(
    '4 days overdue',
  );

  const timeline = rail.getByRole('list', {
    name: 'Placement, legal custody and court events for Avery Testcase',
  });
  await expect(timeline.getByRole('listitem').first()).toContainText('Adjudication hearing');
  await expect(timeline.getByRole('listitem').first()).toContainText('Scheduled');
  await expect(timeline).toContainText('SYN Maple Foster Home');
  await expectAccessible(page);
});

test('items open their tab or the child profile section; tiles open theirs', async ({ page }) => {
  await summary(page);
  const rail = await openCase(page);
  const entry = rail.getByRole('region', { name: 'Out-of-home entry checklist' });
  await expect(entry.getByRole('link', { name: 'New school' })).toHaveAttribute(
    'href',
    `/app/persons/${PERSONS.child.id}?section=education`,
  );
  await entry.getByRole('button', { name: 'Court order', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Court', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await rail.getByRole('button', { name: /^Days in care/ }).click();
  await expect(page.getByRole('tab', { name: 'Removal and placement' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await rail.getByRole('link', { name: 'Health information' }).click();
  await expect(page).toHaveURL(
    (u) => u.pathname === `/app/persons/${PERSONS.child.id}` && u.searchParams.get('section') === 'health',
  );
});

test('the child picker shows the second child, waiting for removal approval', async ({ page }) => {
  await summary(page);
  const rail = await openCase(page);
  const picker = rail.getByRole('group', { name: 'Child in care' });
  await expect(picker.getByRole('button', { name: 'Avery Testcase' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await picker.getByRole('button', { name: `${SECOND_CHILD.givenName} ${SECOND_CHILD.familyName}` }).click();
  await expect(picker.getByRole('button', { name: 'Riley Testcase' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const tiles = rail.getByRole('list', { name: 'Out-of-home figures for Riley Testcase' });
  await expect(
    tiles.getByRole('button', { name: /^Days in care — Removal waiting for approval/ }),
  ).toBeVisible();
  await expect(tiles.getByText('No current placement or living arrangement')).toBeVisible();
  await expect(tiles.getByText('No legal custody recorded')).toBeVisible();
  await expect(rail.getByRole('region', { name: 'Next steps' })).toContainText('No open next steps.');
  const entry = rail.getByRole('region', { name: 'Out-of-home entry checklist' });
  await expect(entry.getByText('Placement items count from the placement: no placement yet.')).toBeVisible();
  await expect(
    entry.getByRole('listitem').filter({ hasText: 'Out-of-home safety assessment' }),
  ).toContainText('Counts from the placement: no placement yet.');
  await expectAccessible(page);
});

test('a viewer without court access sees "No access", never invented court figures', async ({ page }) => {
  await summary(page, OOH_SUMMARY_NO_COURT);
  const rail = await openCase(page);
  const tiles = rail.getByRole('list', { name: 'Out-of-home figures for Avery Testcase' });
  await expect(rail.getByRole('group', { name: 'Child in care' })).toHaveCount(0);
  await expect(tiles.getByText('No access')).toHaveCount(2);
  await expect(tiles.getByText('You may not read court records')).toHaveCount(2);
  await expect(rail.getByText('Court events are not shown: you may not read court records.')).toBeVisible();
  await expectAccessible(page);
});

test('no rail and no request without a child in care, or when the summary fails', async ({ page }) => {
  const calls = await summary(page);
  const rail = await openCase(page, SERVICE_CASE_OPEN.id);
  await expect(rail.getByRole('heading', { name: 'People on the case' })).toBeVisible();
  await expect(rail.getByRole('region', { name: 'Out-of-home care' })).toHaveCount(0);
  expect(calls).toEqual([]);

  await page.unroute('**/api/v1/casework/cases/*/out-of-home/summary');
  await page.route('**/api/v1/casework/cases/*/out-of-home/summary', (route) =>
    route.fulfill({
      status: 403,
      json: { code: 'FORBIDDEN', message: 'No', details: [], correlationId: 'SYN-403' },
    }),
  );
  const inCare = await openCase(page);
  await expect(inCare.getByRole('heading', { name: 'People on the case' })).toBeVisible();
  await expect(inCare.getByRole('region', { name: 'Out-of-home care' })).toHaveCount(0);
});

test('below 64rem the rail drops below the case content', async ({ page }) => {
  const width = page.viewportSize()?.width ?? 1440;
  test.skip(width >= 1024, 'The rail sits beside the content from 64rem.');
  await summary(page);
  const rail = await openCase(page);
  const panel = page.locator('#case-panel');
  const [p, r] = await Promise.all([panel.boundingBox(), rail.boundingBox()]);
  expect(p && r && r.y >= p.y + p.height - 1).toBe(true);
  // No horizontal page scroll.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
