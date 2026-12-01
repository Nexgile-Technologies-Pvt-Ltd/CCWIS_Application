import { expect, test } from '@playwright/test';
import { completeNewPerson } from './add-person';

/**
 * Increment 113 (product owner, 2026-10-21: "unable to add the person"): creating a person who
 * closely matches an existing record asks for a reason. The reason box gets the focus, and once a
 * reason is given the person is created and added to the report. Synthetic data.
 */
const PASSWORD = process.env['DEV_USER_PASSWORD'] ?? '';
const SHOTS = process.env['LIVE_SHOTS'] ?? 'test-results/live';
// A fresh name and birth date each run: earlier runs' twins stay in the shared database and would match.
const letters = (n: number) =>
  Array.from({ length: n }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
const family = 'Q' + letters(8);
const BORN = `2019-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`;

test.skip(!PASSWORD, 'Set DEV_USER_PASSWORD (from .env) to run the live walk');

test('a near-duplicate person needs a reason, then is created and added', async ({ browser }) => {
  // Long walk (two persons, relationships, a profile record): over 120 s when the whole suite runs.
  test.slow();
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto('/app/home');
    await page.locator('#username').fill('syn.intake');
    await page.locator('#password').fill(PASSWORD);
    await page.locator('#kc-login').click();
    await page.waitForURL(/localhost:4200\/app\//);
    await page.getByRole('link', { name: 'New report' }).first().click();
    await page.getByLabel('Phone').check();
    await page.getByRole('button', { name: 'Start the report' }).click();
    await page.waitForURL(/intake\/reports\//);
    await page.getByLabel('Role (required)').selectOption('education');
    await page.getByLabel('First name (required)').fill('SYN');
    await page.getByLabel('Last name (required)').fill('Reporter');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    for (const [given, last] of [
      ['Casey', true],
      ['Casey', false],
    ] as const) {
      await page.getByLabel('Given name').fill(given);
      await page.getByLabel('Family name (required)').fill(family);
      await page.getByLabel('Date of birth').fill(BORN);
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      await page.getByRole('button', { name: 'Create new person' }).click();
      // Increment 149 (CJAMS ADD PERSON INVOLVED): the whole profile opens. The same name and date
      // of birth again: saving asks why a new record is needed.
      await completeNewPerson(
        page,
        'Alleged victim',
        BORN,
        last ? {} : { duplicateReason: 'SYN: a different child (twin)' },
      );
      if (!last) await page.screenshot({ path: `${SHOTS}/intake-duplicate-reason.png` });
    }
    await expect(page.getByRole('button', { name: `Remove Casey ${family}` })).toHaveCount(2);
    // Increment 114 (CJAMS Relationship tab): the twins are siblings; the reverse shows too.
    await page.getByRole('tab', { name: 'Relationships' }).click();
    await page.getByRole('button', { name: /^Edit what Casey/ }).click();
    await page.getByLabel(/is the … of/).selectOption('sibling');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    // Increment 149: Gender is now required (female here), so the CJAMS label is gendered.
    await expect(
      page
        .locator('#intake-panel')
        .getByRole('listitem')
        .getByText(/Sister$/),
    ).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/intake-relationships.png`, fullPage: true });
    // Increment 115 (CJAMS person profile tabs): the name opens the profile; a Military record is filed.
    await page.getByRole('tab', { name: 'Persons involved' }).click();
    await page
      .locator('#intake-panel')
      .getByRole('link', { name: `Casey ${family}` })
      .first()
      .click();
    // Video 10 validation (C-2.9): Military is for adults (person-records.kinds minAge 18); this
    // child born in 2019 gets the note and no Add; the Employment record is filed instead.
    await page.getByRole('tab', { name: 'Military' }).click();
    await expect(page.getByText('Military service is recorded for people aged 18 and over.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add military service' })).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/person-military.png`, fullPage: true });
    await page.getByRole('tab', { name: 'Employment' }).click();
    await page.getByRole('button', { name: 'Add employment' }).click();
    await page.getByRole('textbox', { name: /^Employer/ }).fill('SYN Lemonade Stand');
    await page.getByRole('textbox', { name: /^Start date/ }).fill('2026-06-01');
    await page.getByRole('button', { name: 'Save the employment' }).click();
    await expect(page.getByText('Employment saved.')).toBeVisible();
    await expect(page.getByText('SYN Lemonade Stand', { exact: true })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/intake-tabs.png`, fullPage: true });
  } finally {
    await context.close();
  }
});
