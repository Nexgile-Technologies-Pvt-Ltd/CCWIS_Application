import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { INTAKE_SUMMARY } from './fixtures-summary';
import { mockApi } from './mock-api';

/**
 * Demo validation video 3 (matrix rows C-190 and C-191; frame f0065 @15m00s, the service case
 * SUMMARY): a case opened from a request for services shows "Service type: Request for Services"
 * and the request's types as its service sub type, and the reporter block shows the reporter's
 * title and phone extension. A case opened from a CPS report keeps the case label. Synthetic data.
 */
const RFS_SUMMARY = {
  ...INTAKE_SUMMARY,
  dangerToWorker: false,
  purpose: 'request-for-services',
  requestTypes: ['in-home-services'],
  requestSubTypes: ['services-to-family-and-children'],
  reporter: { ...INTAKE_SUMMARY.reporter, title: 'Teacher', phoneExt: '12' },
};

const CODES: Record<string, { key: string; label: string }[]> = {
  'intake-purpose': [{ key: 'request-for-services', label: 'Request for Services' }],
  'rfs-type': [{ key: 'in-home-services', label: 'In-home services' }],
  'in-home-subtype': [{ key: 'services-to-family-and-children', label: 'Services to families and children' }],
};

const dd = (page: Page, label: string) =>
  page.locator(`xpath=//dt[normalize-space()="${label}"]/following-sibling::dd[1]`).first();

async function openCase(page: Page, intakeSummary: unknown): Promise<void> {
  await mockApi(page);
  for (const [table, values] of Object.entries(CODES))
    await page.route(`**/api/v1/config/code-tables/${table}/values`, (route) =>
      route.fulfill({ json: values }),
    );
  await page.route(`**/api/v1/casework/cases/${SERVICE_CASE_OPEN.id}`, (route) =>
    route.fulfill({ json: { ...SERVICE_CASE_OPEN, intakeSummary } }),
  );
  await page.goto(`/app/casework/cases/${SERVICE_CASE_OPEN.id}`);
  await expect(page.getByRole('heading', { name: 'Summary' })).toBeVisible();
}

test('C-190, C-191: a request-for-services case shows the request type, sub type, title and extension', async ({
  page,
}) => {
  await openCase(page, RFS_SUMMARY);
  await expect(dd(page, 'Service type')).toHaveText('Request for Services');
  await expect(dd(page, 'Service sub type')).toHaveText(
    'In-home services · Services to families and children',
  );
  await expect(dd(page, 'Title')).toHaveText('Teacher');
  await expect(dd(page, 'Phone')).toHaveText('555-0100 ext. 12');
  await expectAccessible(page);
});

test('a case opened from a CPS report keeps the case label as its service type', async ({ page }) => {
  await openCase(page, { ...INTAKE_SUMMARY, dangerToWorker: false });
  await expect(dd(page, 'Service type')).toHaveText('Service case · In-home services case');
  await expect(page.locator('dt', { hasText: /^Service sub type$/ })).toHaveCount(0);
  await expect(dd(page, 'Title')).toHaveText('Not provided');
  await expect(dd(page, 'Phone')).not.toContainText('ext.');
});
