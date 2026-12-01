import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { INTAKE_QUEUE, INTAKE_ROWS, mockIntakeWorker, USEFUL_LINKS } from './fixtures-intake-224';
import { showRail } from './rail';

/**
 * Increment 224 (intake redesign, docs/design/intake-mockups-2026-11-05.md screen 1): the intake
 * worker's Workspace: greeting, four KPI tiles, the work queue (tabs, chips, sort, groups, pages)
 * and the right rail (week, workload donut, priority alerts, recent reports, useful links).
 * Desktop runs at 1440px; tablets at 1024 and 768; the phone at 390. Synthetic data only.
 */
async function wide(page: Page): Promise<void> {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
}

test('the intake Workspace: greeting, tiles, work queue and rail', async ({ page }) => {
  await wide(page);
  await mockIntakeWorker(page, USEFUL_LINKS);
  await page.goto('/app/home');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    /^Good (morning|afternoon|evening), Intake$/,
  );
  // The New report link the live walks use is still the first of its name.
  await expect(page.getByRole('link', { name: 'New report' }).first()).toHaveAttribute(
    'href',
    '/app/intake/new',
  );
  // Four tiles with the server counts; each drills into its records below.
  for (const [name, value] of [
    ['Overdue items', '3'],
    ['Due today', '1'],
    ['Waiting for your supervisor', '1'],
    ['My intakes', String(INTAKE_ROWS.length)],
  ] as const)
    await expect(page.getByRole('button', { name: new RegExp(`^${name} ${value}`) })).toBeVisible();
  const overdue = page.getByRole('button', { name: /^Overdue items/ });
  await overdue.click();
  await expect(overdue).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Overdue items', level: 2 })).toBeVisible();
  await overdue.click();

  // The work queue: tabs, chips with counts, groups, rows joined to the user's reports.
  const tabs = page.getByRole('tablist', { name: 'Your work' });
  await expect(tabs.getByRole('tab', { name: 'My work queue' })).toHaveAttribute('aria-selected', 'true');
  // CPS-032: All lists the recently completed work too.
  const open =
    INTAKE_QUEUE.groups.overdue.length +
    1 +
    INTAKE_QUEUE.groups.upcoming.length +
    INTAKE_QUEUE.groups.done.length;
  const chips = page.getByRole('group', { name: 'Show in My work queue' });
  await expect(chips.getByRole('button', { name: `All ${open}` })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Overdue (3)' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: 'IR-26-0100' }).first()).toBeVisible();
  await expect(page.getByText('7 days overdue')).toBeVisible();
  await expect(page.getByText(`Showing 1–10 of ${open}`)).toBeVisible();
  await expectAccessible(page);

  await page
    .getByRole('navigation', { name: 'Pages of My work queue' })
    .getByRole('button', { name: 'Next page' })
    .click();
  await expect(page.getByText(`Showing 11–${open} of ${open}`)).toBeVisible();
  await chips.getByRole('button', { name: /^Overdue/ }).click();
  await expect(page.getByRole('button', { name: /^Coming up/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Overdue (3)' }).click();
  await expect(page.getByRole('button', { name: 'Overdue (3)' })).toHaveAttribute('aria-expanded', 'false');
  await expect(
    page.getByRole('tabpanel').getByRole('link', { name: 'IR-26-0100', exact: true }),
  ).toBeHidden();

  // Tabs: arrow keys move and choose.
  await tabs.getByRole('tab', { name: 'My work queue' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'My reports' })).toBeFocused();
  await expect(tabs.getByRole('tab', { name: 'My reports' })).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.getByRole('tabpanel').getByRole('link', { name: 'IR-26-0111', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('End');
  await expect(tabs.getByRole('tab', { name: 'Recently completed' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Recently completed (1)' })).toBeVisible();

  // The rail, from the same data: the week, the workload donut with its legend, alerts, reports, links.
  await showRail(page, 'Your week at a glance');
  const rail = page.getByRole('complementary', { name: 'Your week at a glance' });
  await expect(rail.getByRole('heading', { name: 'My week at a glance' })).toBeVisible();
  await expect(rail.getByRole('button', { name: 'Show the week before' })).toBeVisible();
  const legend = rail.getByRole('list', { name: /^Workload summary: \d+ Total tasks$/ });
  await expect(legend.getByRole('listitem')).toHaveCount(3);
  await expect(legend).toContainText('Overdue');
  await expect(rail.getByRole('heading', { name: /^Priority alerts/ })).toBeVisible();
  await expect(rail.getByRole('link', { name: /Immediate response criteria/ })).toBeVisible();
  await expect(rail.getByRole('link', { name: /Returned for changes/ })).toBeVisible();
  await expect(rail.getByRole('heading', { name: 'Recent reports' })).toBeVisible();
  await expect(rail.getByRole('link', { name: 'Screening guidelines (opens in a new tab)' })).toHaveAttribute(
    'href',
    'https://example.org/screening',
  );
  await expectAccessible(page);
});

test('Useful links are hidden when the agency has none; the week moves', async ({ page }) => {
  await wide(page);
  await mockIntakeWorker(page);
  await page.goto('/app/home');
  await showRail(page, 'Your week at a glance');
  const rail = page.getByRole('complementary', { name: 'Your week at a glance' });
  await expect(rail.getByRole('heading', { name: 'Recent reports' })).toBeVisible();
  await expect(rail.getByRole('heading', { name: 'Useful links' })).toHaveCount(0);
  const range = rail.locator('.range');
  const before = await range.textContent();
  await rail.getByRole('button', { name: 'Show the week after' }).click();
  await expect(range).not.toHaveText(before ?? '');
  await expectAccessible(page);
});
