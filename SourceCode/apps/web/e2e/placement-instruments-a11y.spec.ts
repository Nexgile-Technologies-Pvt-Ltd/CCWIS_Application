import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { PERSONS } from './fixtures-cps-ir';
import {
  FACILITATOR_OPTIONS,
  PLACEMENT_CODES,
  PLACEMENT_CONTEXT,
  PLACEMENT_FORMS,
  PLACEMENT_SERVICE_CASE,
  REFERRAL_ID,
} from './fixtures-placement';
import { mockApi } from './mock-api';

/**
 * Increments 209–210: the placement instruments opened from the service case with the real
 * product-default definitions — the facilitated meeting referral (pre-filled youth, the Placement
 * Request alert and follow-up), the 7-step placement request (persons confirmation, document status,
 * medications from the profile), the home health report (reassessment follow-up) and the placement
 * notice (entry or exit) — and "Assign to Facilitator" after the supervisor accepts a referral.
 * Zero axe violations. Desktop and tablet. Synthetic data only.
 */
test.skip(({ viewport }) => (viewport?.width ?? 1280) < 768, 'desktop and tablet only');

type Post = { path: string; body: unknown };

async function mock(page: Page, posts: Post[] = []): Promise<void> {
  await mockApi(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (method === 'POST' && path === `/casework/assessments/${REFERRAL_ID}/review`) {
      posts.push({ path, body: route.request().postDataJSON() });
      return route.fulfill({
        status: 201,
        json: { id: REFERRAL_ID, status: 'approved', assign: { responsibility: 'meeting-facilitator' } },
      });
    }
    if (method === 'POST' && path === `/casework/assessments/${REFERRAL_ID}/facilitator`) {
      posts.push({ path, body: route.request().postDataJSON() });
      return route.fulfill({ status: 201, json: { facilitator: 'SYN Facilitator' } });
    }
    if (path === `/casework/assessments/${REFERRAL_ID}/facilitator-options`)
      return route.fulfill({ json: FACILITATOR_OPTIONS });
    const form = /^\/work\/forms\/(.+)$/.exec(path)?.[1];
    if (form && PLACEMENT_FORMS[form]) return route.fulfill({ json: PLACEMENT_FORMS[form] });
    if (path === `/casework/cases/${SERVICE_CASE_OPEN.id}/assessment-context`)
      return route.fulfill({ json: PLACEMENT_CONTEXT });
    if (path === `/casework/cases/${SERVICE_CASE_OPEN.id}`)
      return route.fulfill({ json: PLACEMENT_SERVICE_CASE });
    if (path === '/documents') return route.fulfill({ json: [] });
    const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path)?.[1];
    if (code && PLACEMENT_CODES[code]) return route.fulfill({ json: PLACEMENT_CODES[code] });
    return route.fallback();
  });
}

const steps = (page: Page) => page.getByRole('navigation', { name: 'Form steps' });

async function open(page: Page, template: string): Promise<void> {
  await mock(page);
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await page.getByRole('tab', { name: 'Assessments' }).click();
  await page.getByLabel('Assessment to complete').selectOption(template);
}

test('meeting referral: three steps, the youth pre-filled, Placement Change shows the alert and follow-up', async ({
  page,
}) => {
  await open(page, 'facilitated-meeting-referral');
  await expect(steps(page).getByRole('button')).toHaveCount(3);
  await expect(steps(page).locator('.step-icon')).toHaveCount(3);
  await expect(page.getByText('FACILITATED MEETING REFERRAL FORM', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Requestor Contact Information: Phone')).toHaveValue('555-0100');
  await expect(page.getByLabel(/Person ID, row 1/).first()).toHaveValue(PERSONS.child.personNumber);
  await expectAccessible(page);
  await steps(page)
    .getByRole('button', { name: /Family Access/ })
    .click();
  await page.getByLabel('Family Team Decision Meeting - Please select key decision point').check();
  await expect(page.getByText('The Worker must complete Placement Request if Applicable.')).toHaveCount(0);
  await page.getByLabel('Placement Change/Stability').check();
  await expect(page.getByText('The Worker must complete Placement Request if Applicable.')).toBeVisible();
  await expect(
    page.getByRole('group', { name: 'Follow-up' }).getByRole('radio', { name: 'Placement Request required' }),
  ).toBeChecked();
  await expectAccessible(page);
});

test('placement request: seven steps, the persons confirmation, document status and medications', async ({
  page,
}) => {
  await open(page, 'placement-request-attachment-a');
  await expect(steps(page).getByRole('button')).toHaveCount(7);
  await expect(page.getByText(/please verify that all information in the Persons tab/)).toBeVisible();
  await expectAccessible(page);
  await steps(page)
    .getByRole('button', { name: /REQUIRED DOCUMENTS/ })
    .click();
  await page.getByLabel('CANS Assessment (most recent)', { exact: true }).check();
  await expect(page.getByRole('group', { name: /CANS Assessment \(most recent\): status/ })).toBeVisible();
  await expectAccessible(page);
  await steps(page)
    .getByRole('button', { name: /PHYSICAL – MEDICAL/ })
    .click();
  await page
    .getByRole('group', { name: 'Is the youth currently prescribed medications?' })
    .getByRole('radio', { name: 'Yes', exact: true })
    .check();
  await expect(page.getByLabel(/Medication Name, row 1/)).toHaveValue('SYN inhaler');
  await expectAccessible(page);
});

test('home health report: the sanitation inventory and a reassessment follow-up', async ({ page }) => {
  await open(page, 'home-health-report');
  await expect(page.getByRole('group', { name: 'Hot and Cold Running Water' })).toBeVisible();
  await page.getByLabel('No. of Days For Reassess').fill('30');
  await expect(
    page
      .getByRole('group', { name: 'Follow-up' })
      .getByRole('radio', { name: 'Home health reassessment due' }),
  ).toBeChecked();
  await expect(page.getByText(/NOT A FORMAL HOUSING INSPECTION/)).toBeVisible();
  await expectAccessible(page);
});

test('placement notice: an entry asks the entry date and raises the safety assessment; an exit asks the exit date', async ({
  page,
}) => {
  await open(page, 'placement-entry-exit-notification');
  const type = page.getByRole('group', { name: /^Entry type/ });
  await type.getByRole('radio', { name: 'New entry' }).check();
  await expect(page.getByRole('textbox', { name: /Entry date and time/ })).toBeVisible();
  await expect(
    page
      .getByRole('group', { name: 'Follow-up' })
      .getByRole('radio', { name: 'Out-of-home safety assessment required' }),
  ).toBeChecked();
  await type.getByRole('radio', { name: 'Exit' }).check();
  await expect(page.getByRole('textbox', { name: /Exit date and time/ })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Entry date and time/ })).toHaveCount(0);
  await expectAccessible(page);
});

test('accepting a meeting referral opens Assign to Facilitator; another unit lists its workers', async ({
  page,
}) => {
  const posts: Post[] = [];
  await mock(page, posts);
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}?assessment=${REFERRAL_ID}`);
  const review = page.getByRole('form', { name: 'Supervisor review' });
  await expect(review).toBeVisible({ timeout: 20_000 });
  await review.getByLabel('Accepted').check();
  await review.getByRole('button', { name: 'Submission' }).click();
  const dialog = page.getByRole('dialog', { name: 'Assign to Facilitator' });
  await expect(dialog).toBeVisible();
  await expectAccessible(page);
  await dialog.getByLabel('Assign to another UNIT').check();
  await dialog.getByLabel(/Select a Unit/).selectOption('syn-unit-facilitation');
  await dialog.getByLabel(/Select a social worker/).selectOption('syn-user-0022');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(posts.at(-1)).toEqual({
    path: `/casework/assessments/${REFERRAL_ID}/facilitator`,
    body: { unitId: 'syn-unit-facilitation', userId: 'syn-user-0022' },
  });
});
