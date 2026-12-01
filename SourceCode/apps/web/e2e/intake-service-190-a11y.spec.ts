import { expect, test } from '@playwright/test';
import { REPORT_PENDING } from './fixtures-cps-ir';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 190 (WP4): the supervisor's Status "Accepted" (ROH-18), the quick person cards on the
 * service case (ROH-27) and deactivating a user (KIN-32): zero WCAG 2.1 AA violations.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('ROH-18: the supervisor records the Status "Accepted" with the approval', async ({ page }) => {
  await page.route('**/api/v1/config/code-tables/intake-supervisor-status/values', (route) =>
    route.fulfill({ json: [{ key: 'accepted', label: 'Accepted' }] }),
  );
  await page.route(`**/api/v1/intake/reports/${REPORT_PENDING.id}`, (route) =>
    route.fulfill({
      json: {
        ...REPORT_PENDING,
        purposeFields: {
          anonymousReporter: true,
          historyClearanceRequired: false,
          supervisorStatusTable: 'intake-supervisor-status',
        },
      },
    }),
  );
  await page.goto(`/app/intake/reports/${REPORT_PENDING.id}`);
  await expect(page.getByRole('heading', { name: 'Screening decision' })).toBeVisible();
  await expect(page.getByLabel(/^Status/)).toHaveValue('accepted');
  await expectAccessible(page);
});

test('ROH-27: the quick person cards on the case: complete, or ask to remove', async ({ page }) => {
  const card = {
    version: 0,
    givenName: 'SYN',
    birthDate: null,
    age: 30,
    sex: null,
    roles: ['other'],
    personId: null,
    removalReason: null,
  };
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_OPEN.id}/quick-persons`, (route) =>
    route.fulfill({
      json: [
        { ...card, id: 'syn-card-1', familyName: 'Quickfield', status: 'open' },
        {
          ...card,
          id: 'syn-card-2',
          familyName: 'Wrongfield',
          status: 'removal-requested',
          removalReason: 'SYN: named by mistake.',
        },
      ],
    }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await expect(page.getByRole('heading', { name: 'Quick Person History' })).toBeVisible();
  await expect(page.getByText('Removal waiting for the supervisor')).toBeVisible();
  await page.getByRole('button', { name: 'Remove SYN Quickfield' }).click();
  await expect(page.getByLabel(/^Why is this card incorrect\?/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send the removal to the supervisor' })).toBeDisabled();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Complete SYN Quickfield' }).click();
  await expect(page.getByRole('heading', { name: /^Complete the quick person card/ })).toBeVisible();
  await expectAccessible(page);
});

test('KIN-32: the administrator deactivates a user after confirming', async ({ page }) => {
  await page.goto('/app/admin');
  await page.getByRole('link', { name: 'Organisation units' }).click();
  await page.getByRole('button', { name: 'Deactivate SYN Case Worker' }).click();
  await expect(page.getByRole('button', { name: 'Confirm: deactivate SYN Case Worker' })).toBeVisible();
  await expectAccessible(page);
});
