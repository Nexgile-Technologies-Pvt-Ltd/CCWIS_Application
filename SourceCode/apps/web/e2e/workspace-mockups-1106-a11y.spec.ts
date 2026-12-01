import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { expectAccessible, WCAG_TAGS } from './axe';
import { mockRole } from './fixtures-home-252';
import { USEFUL_LINKS } from './fixtures-intake-224';

/**
 * Mockups 2026-11-06 (approved caseworker Workspace and My Cases page): the Workspace's one tabbed
 * work card (My Work Queue with chips, sort, Filters, groups and priority and due pills; My Cases
 * with the three case lists; Recently Completed) and the My Cases page ("Assigned Case Lists").
 * Axe (WCAG 2.1 AA) at 1440 (desktop), 1024, 768 and 390. Synthetic data only.
 */
test.describe.configure({ timeout: 120_000 });

async function open(page: Page, path: string, priority?: object): Promise<void> {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await mockRole(page, 'caseworker');
  if (priority)
    await page.route('**/api/v1/work/ui-settings', (route) =>
      route.fulfill({
        json: { sectionMenu: 'vertical', helpLinks: [], usefulLinks: USEFUL_LINKS, taskPriority: priority },
      }),
    );
  await page.goto(path);
}

test('the Workspace: one work card with My Work Queue, My Cases and Recently Completed', async ({ page }) => {
  // The thresholds come from configuration (ui.task-priority): here Medium only up to 2 days.
  await open(page, '/app/home', { highBelowDays: 0, mediumWithinDays: 2 });
  await expect(page.getByRole('heading', { level: 1, name: /^Good / })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: 'My cases' }).first()).toHaveAttribute('href', '/app/my-cases');

  const tabs = page.getByRole('tablist', { name: 'My work' });
  await expect(tabs.getByRole('tab')).toHaveText(['My Work Queue (6)', 'My Cases', 'Recently Completed']);
  await expect(tabs.getByRole('tab', { name: 'My Work Queue (6)' })).toHaveAttribute('aria-selected', 'true');
  const chips = page.getByRole('group', { name: 'Show in my work' });
  await expect(chips.getByRole('button', { name: 'All 6' })).toHaveAttribute('aria-pressed', 'true');
  // Rows: a priority pill (High overdue; Medium within 2 days; Low later) and the due pill.
  await expect(page.getByText('Priority: High', { exact: true })).toHaveCount(2);
  await expect(page.getByText('Priority: Medium', { exact: true })).toHaveCount(3);
  await expect(page.getByText('Priority: Low', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Tasks shown: 6 of 6')).toBeVisible();
  await expectAccessible(page);

  // Sort and the Filters panel (the kind of work).
  const coming = page.locator('#nu-group-coming > li');
  await expect(coming.first()).toContainText('Contact note');
  await page.getByRole('combobox', { name: 'Sort', exact: true }).selectOption({ label: 'Title (A to Z)' });
  await expect(coming.first()).toContainText('Case plan review');
  const filters = page.getByRole('button', { name: 'Filters' });
  await filters.click();
  await expect(filters).toHaveAttribute('aria-expanded', 'true');
  await page
    .getByRole('combobox', { name: 'Kind of work' })
    .selectOption({ label: 'Approvals waiting for you' });
  await expect(page.getByText('Tasks shown: 1 of 6')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Review Case plan review/ })).toBeVisible();
  await expectAccessible(page);

  // My Cases: the four lists (adoption cases too, even when empty) behind pill buttons.
  await tabs.getByRole('tab', { name: 'My Cases' }).click();
  const lists = page.getByRole('group', { name: 'Which case list' });
  await expect(lists.getByRole('button')).toHaveCount(4);
  await expect(page.getByRole('region', { name: /^My IR Cases Total Case/ })).toBeVisible();
  await expect(chips).toHaveCount(0);
  await expectAccessible(page);

  // Recently Completed: the queue's done work.
  await tabs.getByRole('tab', { name: 'Recently Completed' }).click();
  await expect(page.getByRole('link', { name: /^View Initial contact/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Open Face-to-face contact/ })).toHaveCount(0);
});

test('the My Cases page: Assigned Case Lists with a pill per list', async ({ page }) => {
  await open(page, '/app/my-cases');
  await expect(page.getByRole('heading', { level: 1, name: 'My Cases' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: 'Back to Workspace' })).toHaveAttribute('href', '/app/home');
  await expect(page.getByRole('heading', { level: 2, name: 'Assigned Case Lists' })).toBeVisible();
  const lists = page.getByRole('group', { name: 'Which case list' });
  await expect(lists.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
  const ir = page.getByRole('region', { name: /^My IR Cases/ });
  for (const name of [
    'Case number',
    'Type',
    'Focus',
    'Head of household',
    'Status',
    'Jurisdiction',
    'Action',
  ])
    await expect(ir.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(ir.getByLabel('Search Case #')).toBeVisible();
  await expect(ir.getByRole('radio', { name: 'In Progress' })).toBeChecked();
  await expect(ir.getByRole('button', { name: /Export all/ })).toBeVisible();
  await expectAccessible(page);
  await lists.getByRole('button', { name: /^My Service Case/ }).click();
  const svc = page.getByRole('region', { name: /^My Service Case/ });
  await expect(svc.getByRole('columnheader', { name: 'Program area', exact: true })).toBeVisible();
  await expect(ir).toBeHidden();
  await expectAccessible(page);
});

test('the caseworker and supervisor Workspaces and My Cases in all seven themes', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'the themes are checked once, at 1440px');
  const sweep = async (label: string) => {
    for (const theme of ['blue', 'green', 'orange', 'north', 'light', 'dark', 'contrast']) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      const results = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();
      expect(results.violations, `${label}, theme ${theme}`).toEqual([]);
    }
  };
  await open(page, '/app/home');
  await expect(page.getByRole('heading', { level: 1, name: /^Good / })).toBeVisible({ timeout: 20_000 });
  await sweep('caseworker Workspace');
  await page.goto('/app/my-cases');
  await expect(page.getByRole('heading', { level: 1, name: 'My Cases' })).toBeVisible({ timeout: 20_000 });
  await sweep('My Cases');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await mockRole(page, 'supervisor');
  await page.goto('/app/home');
  await expect(page.getByRole('heading', { level: 1, name: 'Case Supervisor Workspace' })).toBeVisible({
    timeout: 20_000,
  });
  await sweep('supervisor Workspace');
});
