import { expect, test, type Locator, type Page } from '@playwright/test';
import { CASE, REPORT_DRAFT } from './fixtures-cps-ir';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { PERSON_PROFILE } from './fixtures-person';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 200 (product owner's standing rules, 2026-11-04): one shared section menu on every
 * record page. Vertical by default with small group headings (the intake: numbered steps), an
 * icon on every item, status marks from loaded data, exactly one active item (hover and focus
 * weaker), the collapsed form (icons and marks, tooltips, Escape) and the horizontal setting.
 * Zero axe violations in each state, at desktop, the two tablets and the phone. Synthetic data.
 */
interface MenuCase {
  readonly name: string;
  readonly url: string;
  readonly menu: string;
  /** Group headings in the vertical menu (none for the intake's numbered steps). */
  readonly groups: readonly string[];
  /** A section with a mark, and the words of its text alternative. */
  readonly marked: readonly [section: string, description: RegExp];
}

const RECORDS: readonly MenuCase[] = [
  {
    name: 'CPS case',
    url: `/app/investigation/cases/${CASE.id}`,
    menu: 'Record sections',
    groups: ['Overview', 'Investigation', 'Actions', 'Close'],
    marked: ['Contacts and visits', /Overdue\. \d+ contacts?\./],
  },
  {
    name: 'service case',
    url: `/app/casework/cases/${SERVICE_CASE_OPEN.id}`,
    menu: 'Case sections',
    // Increment 254 (look kit): numbered steps, as the intake record; the numbers replace the group headings.
    groups: [],
    marked: ['Overview', /\d+ (person|people)\./],
  },
  {
    name: 'intake',
    url: `/app/intake/reports/${REPORT_DRAFT.id}?step=people`,
    menu: 'Intake sections',
    groups: [],
    marked: ['Report details', /Complete\./],
  },
  {
    name: 'person',
    url: `/app/persons/${PERSON_PROFILE.id}`,
    menu: 'Person profile',
    groups: ['Identity', 'Contact and address'],
    marked: ['Relationships', /\d+ relationships?\./],
  },
];

const width = (page: Page): number => page.viewportSize()?.width ?? 1280;
const wide = (page: Page): boolean => width(page) >= 1024;

async function open(page: Page, r: MenuCase, menu: 'vertical' | 'horizontal' = 'vertical'): Promise<Locator> {
  await mockApi(page);
  if (menu === 'horizontal')
    await page.route('**/api/v1/work/ui-settings', (route) =>
      route.fulfill({ json: { sectionMenu: 'horizontal' } }),
    );
  await page.goto(r.url);
  const tablist = page.getByRole('tablist', { name: r.menu });
  await expect(tablist).toBeVisible();
  return tablist;
}

/** Exactly one selected tab, and it alone carries the active styling. */
async function expectOneActive(tablist: Locator): Promise<void> {
  await expect(tablist.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);
  await expect(tablist.locator('.item.active')).toHaveCount(1);
}

for (const r of RECORDS) {
  test.describe(`${r.name} section menu`, () => {
    test('vertical: groups, an icon on every item, marks, one active item; hover is weaker', async ({
      page,
    }) => {
      const tablist = await open(page, r);
      const tabs = tablist.getByRole('tab');
      const count = await tabs.count();
      expect(count).toBeGreaterThan(1);
      await expect(tablist.locator('[role="tab"] svg.ds-icon').first()).toBeVisible();
      for (let i = 0; i < count; i++) await expect(tabs.nth(i).locator('.ico')).toHaveCount(1);
      if (wide(page)) {
        const heads = (await tablist.locator('.group').allTextContents()).map((h) => h.trim());
        if (r.groups.length) for (const g of r.groups) expect(heads).toContain(g);
        else {
          expect(heads).toEqual([]);
          await expect(tablist.locator('.num').first()).toHaveText('1');
        }
      }
      const [section, words] = r.marked;
      await expect(tablist.getByRole('tab', { name: section, exact: true })).toHaveAccessibleDescription(
        words,
      );
      await expectOneActive(tablist);

      // Hover on another item: no accent bar and no bold, unlike the active one.
      const other = tablist.locator('[role="tab"][aria-selected="false"]').first();
      await other.hover();
      const style = (l: Locator) =>
        l.evaluate((el) => {
          const s = getComputedStyle(el);
          return {
            weight: s.fontWeight,
            bar: `${s.borderLeftColor}|${s.borderBottomColor}`,
            bg: s.backgroundColor,
          };
        });
      const hovered = await style(other);
      const active = await style(tablist.locator('.item.active'));
      expect(hovered.weight).not.toBe(active.weight);
      expect(hovered.bg).not.toBe(active.bg);
      expect(hovered.bar).not.toBe(active.bar);
      await expectOneActive(tablist);
      await expectAccessible(page);
    });

    test('collapsed: icons and marks, names kept, tooltip on hover, Escape dismisses', async ({ page }) => {
      test.skip(!wide(page), 'the section menu is a column beside the content from 64rem');
      const tablist = await open(page, r);
      const tabs = tablist.getByRole('tab');
      const names = await tabs.evaluateAll((els) => els.map((e) => e.getAttribute('id')));
      await page.getByRole('button', { name: 'Collapse section menu' }).click();
      await expect(page.getByRole('button', { name: 'Expand section menu' })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      expect((await tablist.boundingBox())?.width ?? 99).toBeLessThanOrEqual(64);
      await expect(tabs).toHaveCount(names.length);
      const [section, words] = r.marked;
      const marked = tablist.getByRole('tab', { name: section, exact: true });
      await expect(marked).toHaveAccessibleDescription(words);
      await expect(marked.locator('.marks')).toBeVisible();
      await expect(marked.locator('.ico')).toBeVisible();
      const label = marked.locator('.label');
      await expect(label).toHaveCSS('opacity', '0');
      await marked.hover();
      await expect(label).toHaveCSS('opacity', '1');
      await page.keyboard.press('Escape');
      await expect(label).toHaveCSS('opacity', '0');
      await expectOneActive(tablist);
      await expectAccessible(page);
    });

    test('horizontal setting: tabs above the content, no group headings, arrow keys', async ({ page }) => {
      const tablist = await open(page, r, 'horizontal');
      await expect(tablist).toHaveAttribute('aria-orientation', 'horizontal');
      await expect(tablist.locator('.group')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /section menu$/ })).toHaveCount(0);
      await expectOneActive(tablist);
      const current = tablist.locator('[role="tab"][aria-selected="true"]');
      await current.focus();
      const before = await current.getAttribute('id');
      await page.keyboard.press('ArrowRight');
      await expect(tablist.locator('[role="tab"][aria-selected="true"]')).not.toHaveAttribute(
        'id',
        before ?? '',
      );
      await expect(tablist.locator('[role="tab"][aria-selected="true"]')).toBeFocused();
      await expectOneActive(tablist);
      await expectAccessible(page);
    });
  });
}
