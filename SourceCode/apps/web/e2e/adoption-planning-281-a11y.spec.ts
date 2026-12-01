import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { ADOPTION_PLACED } from './fixtures-adoption';
import {
  ADOPTION_DISCLOSURE_FORM_V3,
  ADOPTION_STEPPER_PLANNING,
  ADOPTION_STEPPER_PLANNING_REVIEW,
} from './fixtures-adoption-281';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 281 (ADP1-35…ADP1-39, ADP2-1…ADP2-5, ADP2-30, ADP2-34, ADP3-1…ADP3-5, ADP3-7…ADP3-14,
 * ADP3-16…ADP3-19): the adoption planning stop's sub-steps. Adoption efforts with the exception and
 * the Add effort dialog; the unsaved-changes warning (D13); emotional ties with the provider search
 * (one row per placement structure); the applicable child assessment's status; the disclosure
 * checklist's draft (D14) and the planning validation (ADP3-5); the supervisor's approval in the
 * footer (ADP3-18). Inline notices (D15). Zero WCAG 2.2 AA violations. Synthetic data only.
 */
const CASE_ID = SERVICE_CASE_IN_CARE.id;
const STOP = `/app/casework/cases/${CASE_ID}/adoption/${ADOPTION_PLACED.id}/adoption-planning`;
const YES_NO = [
  { key: 'yes', label: 'Yes' },
  { key: 'no', label: 'No' },
];
const PROVIDERS = [
  {
    providerId: '0199c000-0000-7000-8000-0000000000p1',
    externalId: 'SYN-P-6001',
    name: 'SYN Resource Home Maple',
    vacancy: 5,
    placementStructure: 'regular-foster-care',
    category: null,
  },
  {
    providerId: '0199c000-0000-7000-8000-0000000000p1',
    externalId: 'SYN-P-6001',
    name: 'SYN Resource Home Maple',
    vacancy: 5,
    placementStructure: 'pre-finalized-adoptive-home',
    category: null,
  },
];

interface Call {
  method: string;
  path: string;
  body: unknown;
}

async function planningApi(page: Page, view: unknown = ADOPTION_STEPPER_PLANNING) {
  const calls: Call[] = [];
  await mockApi(page);
  const record = (path: string) => (route: import('@playwright/test').Route) => {
    calls.push({ method: route.request().method(), path, body: route.request().postDataJSON() });
  };
  await page.route('**/api/v1/config/code-tables/yes-no/values', (route) => route.fulfill({ json: YES_NO }));
  await page.route(`**/api/v1/casework/adoptions/${ADOPTION_PLACED.id}/stepper`, (route) =>
    route.fulfill({ json: view }),
  );
  await page.route('**/api/v1/work/forms/casework.adoption-disclosure', (route) =>
    route.fulfill({ json: ADOPTION_DISCLOSURE_FORM_V3 }),
  );
  await page.route(`**/api/v1/casework/adoptions/${ADOPTION_PLACED.id}/planning`, (route) => {
    record('planning')(route);
    return route.fulfill({ json: { id: ADOPTION_PLACED.id, version: 5 } });
  });
  await page.route(`**/api/v1/casework/adoptions/${ADOPTION_PLACED.id}/tie-providers**`, (route) => {
    record('tie-providers')(route);
    return route.fulfill({ json: PROVIDERS });
  });
  await page.route(`**/api/v1/casework/adoptions/${ADOPTION_PLACED.id}/disclosure`, (route) => {
    const body = route.request().postDataJSON() as { draft?: boolean };
    record('disclosure')(route);
    return route.fulfill({
      json: {
        id: ADOPTION_PLACED.id,
        version: 5,
        missing: body.draft ? 1 : 0,
        message: body.draft ? 'Saved as a draft; 1 answer missing.' : 'Adoption checklist saved.',
      },
    });
  });
  await page.route(`**/api/v1/casework/adoptions/${ADOPTION_PLACED.id}/disclosure/submit`, (route) => {
    record('submit')(route);
    return route.fulfill({
      status: 422,
      json: {
        code: 'VALIDATION_FAILED',
        message: 'Please complete the following sub-steps to proceed: Adoption efforts',
        details: [{ field: 'efforts', code: 'PLANNING_INCOMPLETE', message: 'Adoption efforts' }],
        correlationId: 'synthetic-422',
      },
    });
  });
  await page.route('**/api/v1/work/approvals/*/decide', (route) => {
    record('decide')(route);
    return route.fulfill({
      status: 201,
      json: { message: 'Adoption planning is approved successfully.' },
    });
  });
  return calls;
}

const subSteps = (page: Page) => page.getByRole('tablist', { name: 'Adoption planning sub-steps' });

test('Adoption efforts: the sub-steps, the inline notices, the exception and Add effort (ADP1-35, ADP1-36, ADP3-7, ADP3-8)', async ({
  page,
}) => {
  const calls = await planningApi(page);
  await page.goto(STOP);
  await expect(subSteps(page).getByRole('tab')).toHaveText([
    /Adoption efforts/,
    /Emotional ties/,
    /Narrative/,
    /Applicable child assessment/,
    /Disclosure checklist/,
    /Agency adoption steps/,
  ]);
  // D15: the planning alerts are notices on the page, not pop-ups.
  await expect(page.getByText(/Please verify that the child is in a resource home/)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel("Exception granted in the child's best interests").check();
  await page.getByLabel(/Date and time the exception was granted/).fill('2026-08-01T09:00');
  await page.getByRole('button', { name: 'Add effort' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add effort' });
  await expect(dialog).toBeVisible();
  await expectAccessible(page);
  await dialog.getByLabel('Effort date (required)').fill('2026-06-25');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Effort saved.')).toBeVisible();
  const put = calls.find((c) => c.path === 'planning');
  expect(put?.body).toMatchObject({
    section: 'efforts',
    answers: {
      exceptionGranted: true,
      exceptionGrantedAt: '2026-08-01T09:00',
      effortsWithoutSubsidy: [{ effortOn: '2026-06-25', type: null, notes: null }],
    },
  });
  await expectAccessible(page);
});

test('unsaved changes warn on a sub-step switch (D13); emotional ties with the provider search (ADP1-37…ADP2-4)', async ({
  page,
}) => {
  const calls = await planningApi(page);
  await page.goto(STOP);
  await page.getByLabel(/Reasonable but unsuccessful efforts/).check();
  await subSteps(page).getByRole('tab', { name: /Emotional ties/ }).click();
  const leave = page.getByRole('alertdialog', { name: 'Unsaved changes' });
  await expect(leave).toBeVisible();
  await leave.getByRole('button', { name: 'Leave without saving' }).click();
  await expect(page).toHaveURL(/\/adoption-planning\/ties$/);
  await page.getByLabel(/Child is living with resource parent/).check();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add emotional ties' });
  await expect(dialog.getByLabel('Provider', { exact: true })).toBeChecked();
  await dialog.getByLabel('Provider name').fill('Maple');
  await dialog.getByRole('button', { name: 'Search provider' }).click();
  // The same provider once per placement structure it is approved for.
  await expect(dialog.getByRole('radio', { name: /SYN Resource Home Maple/ })).toHaveCount(2);
  await expectAccessible(page);
  await dialog.getByRole('radio', { name: /SYN Resource Home Maple/ }).nth(1).check();
  await dialog.getByRole('button', { name: 'Select provider' }).click();
  await dialog.getByLabel('Relationship to child').fill('SYN pre-adoptive parents');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Emotional tie saved.')).toBeVisible();
  const put = calls.find((c) => c.path === 'planning');
  expect(put?.body).toMatchObject({
    section: 'ties',
    answers: {
      livingWithResource: true,
      significantTies: [
        {
          source: 'provider',
          providerExternalId: 'SYN-P-6001',
          placementStructure: 'pre-finalized-adoptive-home',
          name: 'SYN Resource Home Maple',
          relationship: 'SYN pre-adoptive parents',
        },
      ],
    },
  });
  expect(calls.find((c) => c.path === 'tie-providers')).toBeTruthy();
});

test('Narrative and the applicable child assessment status (ADP2-5, ADP2-30, ADP3-12)', async ({ page }) => {
  await planningApi(page);
  await page.goto(`${STOP}/narrative`);
  await expect(page.getByLabel('Adoption plan begin date (required)')).not.toHaveValue('');
  await expect(page.getByText('Bio-psycho-socio-cultural history for child presentation and disclosure')).toBeVisible();
  await expectAccessible(page);
  await subSteps(page).getByRole('tab', { name: /Applicable child assessment/ }).click();
  await expect(page).toHaveURL(/\/aca$/);
  const block = page.locator('#planning-sub').getByRole('region', { name: 'Applicable child assessment' });
  await expect(block.getByText('Approved', { exact: true })).toBeVisible();
  await expect(block.getByText('Non-applicable child')).toBeVisible();
  await expect(block.getByText('SYN IV-E Supervisor')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the applicable child assessment' })).toBeVisible();
  await expectAccessible(page);
});

test('Disclosure checklist: draft with an answer missing (D14), then the planning validation (ADP3-4, ADP3-5, ADP3-13)', async ({
  page,
}) => {
  const calls = await planningApi(page);
  await page.goto(`${STOP}/disclosure`);
  await page.getByLabel('Disclosure creation date (required)').fill('2026-08-01');
  await page.getByLabel(/Person\(s\) information disclosed to/).fill('SYN prospective adoptive parents');
  await page.getByRole('group', { name: /undiagnosed mental/ }).getByLabel('Yes').check();
  await page.getByLabel(/list of documents pertaining to the child/).fill('SYN school report');
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByText('Saved as a draft; 1 answer missing.')).toBeVisible();
  await expect(page.getByText('Please select Yes/No').first()).toBeVisible();
  expect(calls.find((c) => c.path === 'disclosure')?.body).toMatchObject({
    draft: true,
    answers: { undiagnosed: 'yes', documentsList: 'SYN school report' },
  });
  await expectAccessible(page);
  await page.getByRole('group', { name: /non identifying information/ }).getByLabel('Yes').check();
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  const validation = page.getByRole('dialog', { name: 'Planning validation' });
  await expect(validation).toBeVisible();
  await expect(validation.getByText('Please complete the following sub-steps to proceed:')).toBeVisible();
  await expectAccessible(page);
  await validation.getByRole('button', { name: 'Adoption efforts' }).click();
  await expect(page).toHaveURL(/\/adoption-planning\/efforts$/);
  expect(calls.map((c) => c.path)).toContain('submit');
});

test('the supervisor sees the footer and approves the adoption planning (ADP3-14, ADP3-16…ADP3-19)', async ({
  page,
}) => {
  const calls = await planningApi(page, ADOPTION_STEPPER_PLANNING_REVIEW);
  await page.goto(`${STOP}/disclosure`);
  const footer = page.getByRole('region', { name: 'Approval' });
  await expect(footer.getByText('Review', { exact: true })).toBeVisible();
  await expect(footer.getByText('SYN Worker Lee')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save as draft' })).toHaveCount(0);
  await expectAccessible(page);
  await footer.getByRole('button', { name: 'Approve' }).click();
  const confirm = page.getByRole('dialog', { name: 'Approve the adoption planning?' });
  await confirm.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Adoption planning is approved successfully.')).toBeVisible();
  expect(calls.find((c) => c.path === 'decide')?.body).toMatchObject({ decision: 'approve' });
});
