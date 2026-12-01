import { expect, test } from '@playwright/test';
import { REPORT_DRAFT } from './fixtures-cps-ir';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 144 (video fidelity, CJAMS intake screening tab): the alleged victims and maltreators on
 * the tool, "No overrides apply" by default with the screen-in override greyed once an item is
 * marked, the response time decision, Dangered influence and the greyed derived criteria. Zero WCAG
 * 2.1 AA violations (engineering-standard §5.5). Synthetic fixtures only.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('screening tool: people, overrides, response time decision, Dangered influence, derived criteria', async ({
  page,
}) => {
  await page.goto(`/app/intake/reports/${REPORT_DRAFT.id}?step=screening`);
  await expect(page.getByRole('heading', { name: 'Screening tool questions' })).toBeVisible();
  // No Safety step: the screening tool holds the response time decision.
  await expect(page.getByRole('tab', { name: /^Safety/ })).toHaveCount(0);

  // Section 1: the alleged victims (remove, reset) and maltreators (reset), from Persons involved.
  const victims = page.getByRole('region', { name: 'Alleged victim(s)' });
  await expect(victims.getByRole('listitem')).toHaveCount(1);
  await victims.getByRole('button', { name: /^Remove .* from the alleged victims$/ }).click();
  await expect(victims.getByText('No alleged victim listed.')).toBeVisible();
  await victims.getByRole('button', { name: 'Reset alleged victim(s)' }).click();
  await expect(victims.getByRole('listitem')).toHaveCount(1);
  await expect(
    page
      .getByRole('region', { name: 'Alleged maltreator(s)' })
      .getByRole('button', { name: 'Reset alleged maltreator(s)' }),
  ).toBeVisible();

  // Every maltreatment group is shown, not only those the allegations open.
  await expect(page.getByLabel('Inadequate supervision')).toBeVisible();
  await expect(page.getByLabel('Sexual molestation')).toBeVisible();

  // Overrides: "No overrides apply" by default; screen-in greyed while an item is marked.
  await expect(page.getByRole('radio', { name: 'No overrides apply' })).toBeChecked();
  await expect(page.getByRole('radio', { name: /^Screen in: No maltreatment/ })).toBeDisabled();
  await page.getByLabel('Injury that appears suspicious').uncheck();
  await expect(page.getByRole('radio', { name: /^Screen in: No maltreatment/ })).toBeEnabled();
  await page.getByLabel('Injury that appears suspicious').check();

  // Response time decision: criteria under "Immediate", greyed ticks under "No immediate".
  await page.getByRole('radio', { name: /^Immediate response required/ }).check();
  await expect(page.getByLabel('Young child left alone')).toBeVisible();
  await page.getByRole('radio', { name: /^No immediate response criteria exist/ }).check();
  await expect(page.getByLabel('Young child left alone')).toHaveCount(0);
  await expect(page.getByLabel('Physical abuse-response within 24 hours')).toBeChecked();
  await expect(page.getByLabel('Physical abuse-response within 24 hours')).toBeDisabled();
  await expect(page.getByLabel('Neglect-response within 5 days')).not.toBeChecked();

  // Dangered influence.
  await expect(page.getByRole('group', { name: 'Dangered influence' })).toBeVisible();
  await expect(
    page.getByRole('group', { name: /child is under 1 year old/ }).getByRole('radio', { name: 'No' }),
  ).toBeChecked();
  await expect(page.getByLabel('Officer First Name')).toBeVisible();
  await expect(page.getByLabel('Badge Number')).toBeVisible();
  await expect(page.getByLabel('Record Number')).toBeVisible();
  await expect(page.getByLabel('Supervisor', { exact: true })).toBeVisible();

  // CPS response type: the derived criterion is greyed and follows the items.
  await page.getByText('Mandatory disqualifying criteria').click();
  const sexualAbuse = page.getByLabel('Sexual Abuse', { exact: true });
  await expect(sexualAbuse).toBeDisabled();
  await expect(sexualAbuse).not.toBeChecked();
  await page.getByLabel('Sexual molestation').check();
  await expect(sexualAbuse).toBeChecked();
  await expectAccessible(page);
});
