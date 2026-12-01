import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { OOH_228_CASE, PLACEMENT_REMINDERS, startPlacement } from './fixtures-ooh-228';
import {
  BIRCH_DETAILS,
  CATEGORY_INFO,
  LOCATIONS,
  PROVIDER_CATEGORIES,
  SEARCH_ROWS,
} from './fixtures-ooh-243';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { mockApi } from './mock-api';

/**
 * Increment 278 (GAP4-4, GAP4-42): a placement whose start falls on a day the guardianship agreement
 * pays, with no approved suspension from that day, is refused with the video's message in generic
 * words; the alert links to the child's suspensions. Zero WCAG 2.2 AA violations. Synthetic data only.
 */
test.describe.configure({ timeout: 90_000 });

const MESSAGE =
  'Placement date is overlapping with the guardianship agreement date. Check and correct the placement date or the guardianship suspension to proceed with the placement.';

const code = (page: Page, table: string, values: unknown) =>
  page.route(`**/api/v1/config/code-tables/${table}/values`, (route) => route.fulfill({ json: values }));

test('the overlap refusal and its link to the suspensions (GAP4-4)', async ({ page }) => {
  await mockApi(page);
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_IN_CARE.id}`, (route) =>
    route.fulfill({ json: OOH_228_CASE }),
  );
  await code(page, 'placement-reminder', PLACEMENT_REMINDERS);
  await code(page, 'placement-category-info', CATEGORY_INFO);
  await code(page, 'placement-provider-category', PROVIDER_CATEGORIES);
  await code(page, 'placement-location', LOCATIONS);
  await page.route('**/api/v1/approvals/subjects/**', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/casework/removals/*/provider-search**', (route) =>
    new URL(route.request().url()).pathname.endsWith('/provider-search')
      ? route.fulfill({ json: SEARCH_ROWS })
      : route.fulfill({ json: BIRCH_DETAILS }),
  );
  await page.route('**/api/v1/casework/removals/*/placements', (route) =>
    route.request().method() !== 'POST'
      ? route.fallback()
      : route.fulfill({
          status: 422,
          json: {
            message: MESSAGE,
            details: [{ field: 'startAt', code: 'OVERLAPS_SUBSIDY', message: MESSAGE }],
          },
        }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Removal and placement' }).click();
  await startPlacement(page, 'Avery Testcase');
  await page.getByLabel('Public', { exact: true }).check();
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('radio', { name: 'Select SYN Foster Home Birch' }).check();
  await page.getByRole('button', { name: 'Next' }).click();
  const form = page.getByRole('group', { name: 'Create a placement for Avery Testcase' });
  await form
    .getByRole('group', { name: /^Response accepted/ })
    .getByLabel('Yes')
    .check();
  await form.getByLabel(/^Begin date/).fill('2026-11-04');
  await form.getByLabel(/^Relationship to child/).selectOption('non-relative');
  await form.getByLabel(/least restrictive placement/).fill('SYN: the closest licensed home to school.');
  await form
    .getByRole('group', { name: /luggage at the time of their placement/ })
    .getByLabel('Yes')
    .check();
  await form.getByRole('button', { name: 'Send for approval' }).click();
  const placementForm = page.locator('ccwis-placement-form');
  await expect(placementForm.getByText(MESSAGE, { exact: true })).toHaveCount(1);
  const link = placementForm.getByRole('link', { name: 'Open the suspensions' });
  await expect(link).toHaveAttribute(
    'href',
    new RegExp(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}/subsidy-suspensions\\?child=`),
  );
  await expectAccessible(page);
});
