import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { WCAG_TAGS } from './axe';
import { mockApi } from './mock-api';

/**
 * Increment 261 (look kit owner): the kit appends of the module rollouts (252 to 260) on the
 * design-system page, and the `ds-avatar` colours checked in all seven themes. Synthetic data only.
 */
async function axeOn(page: Page, selector: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags([...WCAG_TAGS])
    .analyze();
  expect(results.violations).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await page.goto('/app/design-system');
  await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible();
});

test('pills, in-place row actions, the nested record header, wrapped alerts and due words', async ({
  page,
}) => {
  const kit = page.locator('#kit-rollout');
  await expect(kit.getByRole('heading', { level: 2, name: 'Look kit: rollout additions' })).toBeVisible();

  // 254: .ds-pill in a hand-written table, the words carry the meaning.
  const table = kit.getByRole('table', { name: 'Example records with their status' });
  for (const word of ['Draft', 'In review', 'Approved', 'Due today', 'Overdue'])
    await expect(table.locator('.ds-pill', { hasText: word })).toBeVisible();

  // 257: row actions emit acted; a row without open has no link; flush draws no card frame.
  const queue = kit.locator('ds-work-queue');
  await expect(queue.locator('section.queue')).not.toHaveClass(/ds-card/);
  await expect(queue.getByRole('link', { name: 'Open SYN-APR-0101' })).toBeVisible();
  await expect(queue.getByRole('link', { name: /SYN-APR-0102/ })).toHaveCount(0);
  await expect(queue.getByRole('button', { name: 'Return Example payment · SYN-APR-0102' })).toBeDisabled();
  await queue.getByRole('button', { name: 'Approve Example payment · SYN-APR-0102' }).click();
  await expect(kit.getByText('Chosen: approve on SYN-APR-0102')).toBeVisible();

  // 258: the record header as an h3 with an id that names its region; the alert wraps.
  await expect(kit.getByRole('heading', { level: 3, name: 'Request SYN-REQ-0101' })).toHaveAttribute(
    'id',
    'kit-nested-record',
  );
  await expect(kit.locator('section.nested')).toHaveAttribute('aria-labelledby', 'kit-nested-record');
  await expect(kit.locator('ds-priority-alerts.wrap')).toHaveCount(1);
  await expect(kit.getByText(/in the order they arrived/)).toBeVisible();

  // 260: dueWords with a fixed clock.
  for (const words of ['2 days overdue', 'Due today', 'Due in 1 day', 'Due in 15 days'])
    await expect(kit.locator('dl.ds-dl .ds-pill', { hasText: words })).toBeVisible();
  await expect(kit.getByText('Not drawn')).toBeVisible();

  await expect(kit.locator('ds-avatar')).toHaveCount(3);
  await axeOn(page, '#kit-rollout');
});

test('the avatar colours and the rollout examples in all seven themes', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'the themes are checked once, at 1440px');
  for (const theme of ['blue', 'green', 'orange', 'north', 'light', 'dark', 'contrast']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    const results = await new AxeBuilder({ page })
      .include('#kit-rollout')
      .withTags([...WCAG_TAGS])
      .analyze();
    expect(results.violations, `theme ${theme}`).toEqual([]);
  }
});
