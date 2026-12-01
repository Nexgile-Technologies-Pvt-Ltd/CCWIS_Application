import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { WCAG_TAGS } from './axe';
import { mockApi } from './mock-api';
import { showRail } from './rail';

/**
 * Increment 203 (A-9, A-11, A-15, A-18, A-20, D form notes): the example stepper form on the
 * design-system page — steps with icons and ticks, per-person entries with pre-fill, rating scales,
 * requiredWhen, any-yes referral, documents checklist with upload, the missing-required check that
 * jumps across steps, the per-step draft save and the form rail. Zero WCAG 2.2 AA violations and
 * targets of at least 24px at desktop, 1024, 768 and 390 px. Synthetic data only.
 */
async function axeOn(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include('#ds-form-stepper')
    .withTags([...WCAG_TAGS])
    .analyze();
  expect(results.violations).toEqual([]);
}

/** Every visible button, input, select and textarea of the region is at least 24 by 24 px (2.5.8). */
async function targetsAtLeast24(region: Locator): Promise<void> {
  const small = await region
    .locator('button, select, textarea, input:not([type=radio]):not([type=checkbox]), label.point, label.check')
    .evaluateAll((els) =>
      els
        .filter((e) => (e as HTMLElement).offsetParent !== null)
        .map((e) => ({ text: (e.textContent ?? '').trim().slice(0, 40), r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.width < 24 || r.height < 24)
        .map(({ text, r }) => `${text} ${Math.round(r.width)}x${Math.round(r.height)}`),
    );
  expect(small).toEqual([]);
}

const form = (page: Page) => page.locator('#ds-form-stepper');
const steps = (page: Page) => form(page).getByRole('navigation', { name: 'Form steps' });
const bar = (page: Page) => form(page).getByRole('region', { name: 'Form actions' });

async function step(page: Page, name: RegExp): Promise<void> {
  await steps(page).getByRole('button', { name }).click();
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.goto('/app/design-system');
  await expect(page.getByRole('heading', { level: 2, name: /Stepper form/ })).toBeVisible();
});

test('steps: numbered list with icons, one step at a time, sticky actions', async ({ page }) => {
  const items = steps(page).getByRole('button');
  await expect(items).toHaveCount(6);
  await expect(items.first()).toHaveAttribute('aria-current', 'step');
  await expect(items.last()).toContainText('Approval');
  // Every step has its icon (the owner's rule), after the number.
  await expect(steps(page).locator('.step-icon')).toHaveCount(6);
  await expect(form(page).getByRole('group', { name: /Step 1 of 6: Identifying information/ })).toBeVisible();
  await expect(form(page).getByLabel('Worker')).toHaveValue('SYN Case Worker');
  await bar(page).getByRole('button', { name: 'Next' }).click();
  await expect(form(page).getByRole('group', { name: /Step 2 of 6: Clients/ })).toBeFocused();
  await expect(bar(page)).toContainText('Step 2 of 6');
  await bar(page).getByRole('button', { name: 'Back' }).click();
  await expect(form(page).getByRole('group', { name: /Step 1 of 6/ })).toBeVisible();
  await targetsAtLeast24(form(page));
  await axeOn(page);
});

test('save draft per step: the host gets the step id, required answers are not checked', async ({ page }) => {
  await bar(page).getByRole('button', { name: 'Save draft' }).click();
  await expect(form(page).getByText('Draft saved from step identifying')).toBeVisible();
  await expect(form(page).getByRole('alert')).toHaveCount(0);
});

test('per-person entries: add, pick, pre-fill, no person twice, remove', async ({ page }) => {
  await step(page, /Clients/);
  await form(page).getByRole('button', { name: 'Add another client' }).click();
  const first = form(page).getByRole('combobox', { name: /^Client/ }).first();
  await expect(first).toBeFocused();
  await first.selectOption('SYN-P1');
  const entry = form(page).getByRole('group', { name: 'Client 1: SYN Avery Sample' });
  await expect(entry.getByLabel('Date of birth')).toHaveValue('2016-03-04');
  await expect(entry.getByLabel('Date of birth')).toHaveAttribute('readonly', '');
  await expect(entry.getByLabel('Phone')).toHaveValue('555-0100');
  await expect(entry.getByLabel('Phone')).not.toHaveAttribute('readonly', '');
  await form(page).getByRole('button', { name: 'Add another client' }).click();
  const second = form(page).getByRole('group', { name: 'Client 2' }).getByRole('combobox', { name: /^Client/ });
  await expect(second.locator('option')).toHaveText(['Select…', 'SYN Jordan Sample']);
  await form(page).getByRole('button', { name: 'Remove Client 2' }).click();
  await expect(form(page).getByRole('group', { name: /^Client 2/ })).toHaveCount(0);
  await targetsAtLeast24(form(page));
  await axeOn(page);
});

test('rating scales and requiredWhen: a comment is required for a rating of 1 to 3', async ({ page }) => {
  await step(page, /Needs and strengths/);
  const need1 = form(page).getByRole('group', { name: /^Example need 1/ });
  await expect(need1.getByRole('radio')).toHaveCount(4);
  const comment = form(page).getByText('Example need 1 comment');
  await expect(comment).not.toContainText('(required)');
  await need1.getByRole('radio', { name: /Act now/ }).check();
  await expect(comment).toContainText('(required)');
  await need1.getByRole('radio', { name: /None/ }).check();
  await expect(comment).not.toContainText('(required)');
  const skill = form(page).getByRole('group', { name: /^Example skill item/ });
  await expect(skill.getByRole('radio')).toHaveCount(5);
  await skill.getByRole('radio', { name: 'Mostly yes' }).check();
  await expect(skill.getByRole('radio', { name: 'Mostly yes' })).toBeChecked();
  await targetsAtLeast24(form(page));
  await axeOn(page);
});

test('any yes shows the referral and the live decision; the rail shows score and decision', async ({ page }) => {
  await showRail(page, 'Form at a glance');
  const rail = page.getByRole('complementary', { name: 'Form at a glance' });
  await step(page, /Needs and strengths/);
  await form(page).getByRole('group', { name: /^Example need 1/ }).getByRole('radio', { name: /Act now/ }).check();
  await form(page).getByRole('group', { name: /^Example need 2/ }).getByRole('radio', { name: /Act\b/ }).first().check();
  await expect(rail.getByText('Need score')).toBeVisible();
  await expect(rail.locator('dd').first()).toHaveText('5');
  await expect(rail).toContainText('High');
  await step(page, /Screening questions/);
  await expect(form(page).getByRole('group', { name: /Referral made/ })).toHaveCount(0);
  await form(page).getByRole('group', { name: /Example question 2/ }).getByRole('radio', { name: 'Yes' }).check();
  await expect(form(page).getByRole('group', { name: /Referral made \(required\)/ })).toBeVisible();
  await expect(form(page).getByRole('radio', { name: 'Refer for services' })).toBeChecked();
  await expect(rail).toContainText('Refer for services');
  await axeOn(page);
});

test('documents checklist: tick received and upload through the host', async ({ page }) => {
  await step(page, /Documents/);
  const card = form(page).getByRole('checkbox', { name: /Report card received/ });
  await expect(card).not.toBeChecked();
  await form(page).getByRole('button', { name: 'Upload Report card' }).click();
  await expect(card).toBeChecked();
  await expect(form(page).getByText('reportCard.pdf')).toBeVisible();
  await expect(form(page).getByRole('button', { name: 'Replace Report card' })).toBeVisible();
  await form(page).getByRole('checkbox', { name: /Other received/ }).check();
  await targetsAtLeast24(form(page));
  await axeOn(page);
});

test('missing-required check: the summary and the rail jump to the answer, switching steps', async ({ page }) => {
  await bar(page).getByRole('button', { name: 'Submit for approval' }).click();
  const summary = form(page).getByRole('alert');
  await expect(summary).toBeFocused();
  await expect(summary).toContainText('Date completed is required');
  await expect(summary).toContainText('Clients needs at least 1 client');
  await expect(summary).toContainText('Required documents: Report card must be received');
  await expect(summary).toContainText('Route to supervisor is required');
  // Steps now say what is missing.
  await expect(steps(page).getByRole('button', { name: /Documents/ })).toContainText('2 required answers missing');
  // A link to an answer on another step opens that step and moves focus there.
  await summary.getByRole('link', { name: 'Route to supervisor is required' }).click();
  await expect(form(page).getByRole('group', { name: /Step 6 of 6: Approval/ })).toBeVisible();
  await expect(form(page).getByLabel(/Route to supervisor/)).toBeFocused();
  // The rail lists the same items; each jumps too.
  await showRail(page, 'Form at a glance');
  const rail = page.getByRole('complementary', { name: 'Form at a glance' });
  await expect(rail.getByRole('heading', { name: /Missing required answers \(\d+\)/ })).toBeVisible();
  await rail.getByRole('button', { name: /Example need 1 is required/ }).click();
  await expect(form(page).getByRole('group', { name: /Step 3 of 6/ })).toBeVisible();
  await expect(form(page).getByRole('group', { name: /^Example need 1/ }).getByRole('radio').first()).toBeFocused();
  await expect(rail.getByText('Linked follow-ups')).toBeVisible();
  await expect(rail.getByText('Add the second client.')).toBeVisible();
  await axeOn(page);
});
