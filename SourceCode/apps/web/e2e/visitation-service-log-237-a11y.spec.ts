import { expect, type Page, test } from '@playwright/test';
import { PERSONS } from './fixtures-cps-ir';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import {
  CODES_237,
  PROGRAM_237,
  PURCHASES_237,
  SERVICE_LOG_VIEW,
  SERVICE_PROVIDERS_237,
} from './fixtures-service-log-237';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';
import { PURCHASES } from './fixtures-purchases';

/**
 * Increment 237 (OOH-39, OOH-41; spec part B, B12 and B13). The visitation plan: the "needed" notice
 * for a child in care, the grid CLIENT NAME / ESTABLISHED DATE / END DATE / ACTION, every B12 field
 * and the toast "Visitation plan added successfully". The service log: Vendor services (paid) or
 * Agency provided (unpaid), the B13 grid, NEW SERVICE with the provider search and Select, the
 * program name and the estimated begin and end. Zero WCAG 2.1 AA violations. Synthetic fixtures only.
 */
const CASE_ID = SERVICE_CASE_OPEN.id;
test.describe.configure({ timeout: 90_000 });

async function routes(page: Page, posts: { path: string; body: unknown }[]) {
  await mockApi(page);
  for (const [key, values] of Object.entries(CODES_237))
    await page.route(`**/api/v1/config/code-tables/${key}/values`, (r) => r.fulfill({ json: values }));
  await page.route(`**/api/v1/casework/cases/${CASE_ID}`, (r) =>
    r.fulfill({
      json: {
        ...SERVICE_CASE_OPEN,
        visitationPlanNeeded: [
          { personId: PERSONS.child.id, message: 'A child in out-of-home care must have a visitation plan.' },
        ],
      },
    }),
  );
  await page.route(`**/api/v1/casework/cases/${CASE_ID}/service-logs`, async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: SERVICE_LOG_VIEW });
    posts.push({ path: 'service-logs', body: r.request().postDataJSON() });
    return r.fulfill({ status: 201, json: { id: 'new-log' } });
  });
  await page.route(`**/api/v1/casework/cases/${CASE_ID}/service-providers?**`, (r) =>
    r.fulfill({ json: SERVICE_PROVIDERS_237 }),
  );
  await page.route(`**/api/v1/finance/cases/${CASE_ID}/purchase-authorizations`, (r) =>
    r.fulfill({ json: PURCHASES_237 }),
  );
  await page.route(`**/api/v1/casework/cases/${CASE_ID}/visitation-plans`, async (r) => {
    posts.push({ path: 'visitation-plans', body: r.request().postDataJSON() });
    return r.fulfill({ status: 201, json: { id: 'new-plan' } });
  });
}

test('the visitation plan: needed notice, grid, every B12 field and the toast', async ({ page }) => {
  const posts: { path: string; body: unknown }[] = [];
  await routes(page, posts);
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await page.getByRole('tab', { name: 'Service plan' }).click();
  await expect(page.getByText('A child in out-of-home care must have a visitation plan.')).toBeVisible();
  const grid = page.getByRole('table', { name: 'Visitation plans' });
  for (const name of ['Client name', 'Established date', 'End date', 'Action'])
    await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add visitation plan' }).click();
  const form = page.getByRole('form', { name: 'Add visitation plan' });
  await form.getByLabel(/^Client/).selectOption({ label: 'Avery Testcase' });
  await form.getByLabel('Jordan Testcase').check();
  await form.getByLabel('Court Ordered?').selectOption('yes');
  await form.getByLabel('Supervised', { exact: true }).check();
  await form.getByLabel('Comments').fill('SYN: a worker stays in the room.');
  await form.getByLabel(/^Frequency/).selectOption('weekly');
  await form.getByLabel('Visit Duration').selectOption('two-hours');
  await form.getByLabel('Explain', { exact: true }).fill('SYN: Saturday mornings.');
  await form.getByLabel('Agency office').check();
  await form.getByLabel('Child Transportation', { exact: true }).selectOption('agency');
  await form.getByLabel('Visitor Transportation', { exact: true }).selectOption('parent');
  await form.getByLabel('Explain Visit Plan').fill('SYN: weekly supervised family time.');
  await expectAccessible(page);
  // A court order not to visit ticks No visits allowed and hides the schedule.
  await form.getByLabel('Court Ordered?').selectOption('ordered-not-to-visit');
  await expect(form.getByLabel('No visits allowed?')).toBeChecked();
  await expect(form.getByLabel('Visit Duration')).toHaveCount(0);
  await form.getByLabel('No visits allowed?').uncheck();
  await form.getByLabel('Court Ordered?').selectOption('yes');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({
    path: 'visitation-plans',
    body: {
      childPersonId: PERSONS.child.id,
      personIds: [PERSONS.parent.id],
      courtOrdered: 'yes',
      noVisits: false,
      conditions: 'supervised',
      frequency: 'weekly',
      duration: 'two-hours',
      locations: ['agency-office'],
      childTransport: 'agency',
      parentTransport: 'parent',
    },
  });
  await expect(page.getByText('Visitation plan added successfully')).toBeVisible();
});

test('the service log: B13 grid, vendor search and Select, and a new vendor service', async ({ page }) => {
  const posts: { path: string; body: unknown }[] = [];
  await routes(page, posts);
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await page.getByRole('tab', { name: 'Service log' }).click();
  const grid = page.getByRole('table', { name: 'Vendor services (paid)' });
  for (const name of [
    'Provider ID',
    'Provider name',
    'Service',
    'Purchase authorization',
    'Actual begin date',
    'Actual end date',
    'Actions',
  ])
    await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'SYN-VND-237A' })).toBeVisible();
  await expect(grid.getByRole('cell', { name: 'PA-SYN-0001' })).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Agency provided (unpaid)').check();
  await expect(page.getByRole('table', { name: 'Agency provided (unpaid)' })).toContainText(
    'SYN parenting group',
  );
  await page.getByLabel('Vendor services (paid)').check();

  await page.getByRole('button', { name: 'New service' }).click();
  const form = page.getByRole('form', { name: 'New service' });
  await form.getByLabel('Provider name').fill('tutor');
  await form.getByRole('button', { name: 'Search' }).click();
  await form.getByRole('button', { name: 'Select SYN Tutoring Hub' }).click();
  await expect(form.locator('p', { hasText: 'Selected provider:' })).toContainText('SYN Tutoring Hub');
  await form.getByLabel('Service type (required)').selectOption('tutoring');
  await form.getByLabel(/^Client Sub Program Name/).selectOption(PROGRAM_237.id);
  await expect(form.getByLabel('Date referred')).toHaveAttribute('readonly', '');
  await form.getByLabel(/^Frequency/).fill('Weekly');
  await form.getByLabel(/^Duration/).fill('1 hour');
  await form.getByLabel(/^Estimated Begin Date/).fill('2027-01-04');
  await form.getByLabel(/^Estimated End Date/).fill('2027-02-04');
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({
    path: 'service-logs',
    body: {
      kind: 'vendor',
      providerId: SERVICE_PROVIDERS_237[0]!.id,
      serviceType: 'tutoring',
      programAssignmentId: PROGRAM_237.id,
      personIds: [PERSONS.child.id],
      frequency: 'Weekly',
      duration: '1 hour',
    },
  });
  const body = posts[0]!.body as { estimatedStart: string; estimatedEnd: string };
  expect(new Date(body.estimatedEnd).getTime()).toBeGreaterThan(new Date(body.estimatedStart).getTime());
});

/**
 * Demo validation of video 15 (OOH-42): the Authorization link ("Request a purchase") on a vendor
 * service opens Add new purchase authorization with the entry's client and vendor already chosen.
 */
test('Request a purchase carries the client and the vendor of the service log entry', async ({ page }) => {
  const posts: { path: string; body: unknown }[] = [];
  await routes(page, posts);
  const log = SERVICE_LOG_VIEW.logs[0]!;
  await page.route(`**/api/v1/finance/cases/${CASE_ID}/purchase-authorizations`, (r) =>
    r.fulfill({
      json: {
        ...PURCHASES,
        ...PURCHASES_237,
        serviceLogs: [
          {
            id: log.id,
            service: log.service,
            provider: log.providerName,
            plannedStart: log.plannedStart,
            personIds: log.personIds,
            providerId: log.providerId,
          },
        ],
        vendors: [
          ...PURCHASES.vendors,
          {
            id: '0199c000-0000-7000-8000-00000000vv37',
            legalName: 'SYN Counseling Center',
            vendorNumber: 'SYN-V-0237',
            address: 'SYN 2 Elm St, Demo County',
            providerRefId: log.providerId,
          },
        ],
      },
    }),
  );
  await page.goto(`/app/casework/cases/${CASE_ID}`);
  await page.getByRole('tab', { name: 'Service log' }).click();
  await page.getByRole('button', { name: `Request a purchase for ${log.service}` }).click();
  const form = page.getByRole('group', { name: 'Add new purchase authorization' });
  await expect(form.getByLabel('For', { exact: true })).toHaveValue(PERSONS.child.id);
  await expect(form.getByLabel('Vendor Name')).toHaveValue('0199c000-0000-7000-8000-00000000vv37');
  await expect(form.getByText('SYN-V-0237')).toBeVisible();
  await expect(form.getByLabel('Service log entry (Service ID)')).toHaveValue(log.id);
});
