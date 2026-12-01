import { expect, type Page, test } from '@playwright/test';
import { PERSON_CARD_CASES } from './fixtures-person-card';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 213 (C-1.1–C-1.3): the persons section of the CPS case and the service case, with the
 * five sub-tabs and their counts, the shared person card (head-of-household tag, phone tooltip,
 * program area, person ID, age at referral, footer icon buttons with names and tooltips) and its
 * native dialog pop-ups (program assignments, removal history, placement history) that return
 * focus to their button. Zero WCAG 2.2 AA violations on desktop and tablet. Synthetic data only.
 */
test.beforeEach(async ({ page }) => {
  // The pages load several sections; give a busy machine time (the assertions stay the same).
  test.setTimeout(120_000);
  await mockApi(page);
});

async function checkCard(page: Page): Promise<void> {
  const groups = page.getByRole('tablist', { name: 'Persons' });
  for (const name of [
    'Active in household 1',
    'Active others 0',
    'Inactive 1',
    'Collateral 0',
    'Quick person history 1',
  ])
    await expect(groups.getByRole('tab', { name })).toBeVisible({ timeout: 30_000 });
  const card = page.getByRole('article', { name: /Avery Testcase/ });
  await expect(card.getByText('P-26-00001')).toBeVisible();
  await expect(card.getByText('Age at referral')).toBeVisible();
  await expect(card.getByRole('button', { name: /^Program area: / })).toBeVisible();
  await expect(card.getByRole('link', { name: 'Profile of Avery Testcase' })).toBeVisible();
  await expectAccessible(page);

  // The program-area pop-up: every assignment ever; Escape closes it and focus returns.
  const program = card.getByRole('button', { name: /^Program area:/ });
  await program.click();
  const dialog = page.getByRole('dialog', { name: /Program assignments/ });
  await expect(dialog.getByRole('cell', { name: 'Ended' })).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(program).toBeFocused();

  // Removal and placement history pop-ups (Close returns focus too).
  for (const [button, title, cell] of [
    ['Removal history of Avery Testcase', /Removal history/, 'In care'],
    ['Placement history of Avery Testcase', /Placement history/, 'SYN Kin Home'],
  ] as const) {
    const opener = card.getByRole('button', { name: button });
    await opener.hover();
    await expect(card.getByText(button.split(' of ')[0]!, { exact: true })).toBeVisible();
    await opener.click();
    const pop = page.getByRole('dialog', { name: title });
    await expect(pop.getByRole('cell', { name: cell })).toBeVisible();
    await expectAccessible(page);
    await pop.getByRole('button', { name: 'Close' }).click();
    await expect(opener).toBeFocused();
  }
}

test('CPS case Household: person cards, sub-tabs with counts and pop-ups', async ({ page }) => {
  await page.goto(`/app/investigation/cases/${PERSON_CARD_CASES.cps}`);
  await page.getByRole('tab', { name: 'Household', exact: true }).click();
  await checkCard(page);
  // The parent: head of household, phones on hover and focus, the initial-contact-caregiver mark.
  await page
    .getByRole('tablist', { name: 'Persons' })
    .getByRole('tab', { name: /^Inactive/ })
    .click();
  const parent = page.getByRole('article', { name: /Jordan Testcase/ });
  await expect(parent.getByText('Head of household')).toBeVisible();
  await expect(parent.getByText('Initial contact caregiver')).toBeVisible();
  await parent.getByRole('button', { name: 'Phone numbers of Jordan Testcase' }).focus();
  await expect(parent.getByRole('tooltip')).toContainText('555-0142');
  await page.keyboard.press('Escape');
  await expect(parent.getByRole('tooltip')).toBeHidden();
  await expectAccessible(page);
});

test('service case Overview: the same person card and the quick person history', async ({ page }) => {
  await page.goto(`/app/casework/cases/${PERSON_CARD_CASES.service}`);
  await checkCard(page);
  await page
    .getByRole('tablist', { name: 'Persons' })
    .getByRole('tab', { name: /^Quick person history/ })
    .click();
  const log = page.getByRole('table', { name: 'Quick person history' });
  await expect(log.getByRole('columnheader')).toHaveText([
    'First name',
    'Last name',
    'User',
    'Date and time',
    'Activity',
  ]);
  await expect(log.getByRole('cell', { name: 'Added at intake' })).toBeVisible();
  await expectAccessible(page);
});
