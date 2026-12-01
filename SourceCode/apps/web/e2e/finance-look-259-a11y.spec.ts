import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { ACA_FORM, ADOPTION_WORKSHEET_FORM, ASSISTANCE_ROW, ASSISTANCE_VIEW } from './fixtures-assistance';
import { ESIGN_CERTIFICATE } from './fixtures-esign';
import { PAYMENT_RUN } from './fixtures-finance';
import { IVE_ROW } from './fixtures-ive';
import { ACCOUNT_PROVIDER } from './fixtures-receivable-accounts';
import { mockApi } from './mock-api';

/**
 * Increment 259 (look kit rollout: finance, eligibility, e-signature certificate, youth credit
 * checks). List pages: the page header drawing, the KPI row, the status tiles that narrow the list,
 * pills, and the rail (summary donut, priority alerts, useful links). Record pages: the breadcrumb,
 * the header card with the orange accent and its fact strip and Print, banded sections and the
 * numbered section menu. Zero WCAG 2.2 AA violations at 1440, 1024, 768 and 390. Synthetic data only.
 */

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  // As assistance-a11y.spec.ts: the assistance list and one determination.
  await page.route('**/api/v1/eligibility/assistance?program=*', (r) =>
    r.fulfill({ json: [ASSISTANCE_ROW] }),
  );
  await page.route(`**/api/v1/eligibility/assistance/${ASSISTANCE_ROW.id}`, (r) =>
    r.fulfill({ json: ASSISTANCE_VIEW }),
  );
  await page.route('**/api/v1/work/forms/ive.aca', (r) => r.fulfill({ json: ACA_FORM }));
  await page.route('**/api/v1/work/forms/ive.adoption-worksheet', (r) =>
    r.fulfill({ json: ADOPTION_WORKSHEET_FORM }),
  );
});

/** The rail is collapsed by default below 80rem (increment 199); open it where it is. */
async function rail(page: Page, name: string) {
  const show = page.getByRole('button', { name: `Show ${name}` });
  if (await show.isVisible()) await show.click();
  return page.getByRole('complementary', { name });
}

const LISTS: [string, string, string, string][] = [
  ['/app/finance', 'Payments', 'Payments at a glance', 'Placement validations summary'],
  [
    '/app/finance/purchases',
    'Purchase payments',
    'Purchases at a glance',
    'Approved purchase authorizations by invoice status',
  ],
  [
    '/app/finance/ancillary',
    'Ancillary payments',
    'Ancillary at a glance',
    'Ancillary payments on this page by check status',
  ],
  [
    '/app/finance/maintenance',
    'Maintenance payments',
    'Maintenance at a glance',
    'Paid months by check status',
  ],
  ['/app/finance/receivables', 'Receivables', 'Receivables summary', 'Receivables by status'],
  ['/app/finance/vendors', 'Vendors', 'Vendors at a glance', 'Vendors summary'],
  ['/app/finance/rates', 'Foster care rates', 'Rates at a glance', 'Rate rows by rate type'],
  [
    '/app/eligibility/assistance',
    'IV-E adoption and guardianship assistance',
    'Assistance at a glance',
    'Determinations by status',
  ],
  ['/app/credit-checks', 'Youth credit checks', 'Credit checks at a glance', 'Credit checks summary'],
];

for (const [url, title, railName, tiles] of LISTS)
  test(`list on the look kit: ${title}`, async ({ page }) => {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    // The synthetic assistance row is an adoption determination (the first tab is applicability).
    if (url === '/app/eligibility/assistance')
      await page.getByRole('tab', { name: 'Adoption', exact: true }).click();
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible();
    await expect(page.getByRole('group', { name: tiles })).toBeVisible();
    const r = await rail(page, railName);
    await expect(r).toBeVisible();
    await expectAccessible(page);
  });

test('status tiles narrow the vendor cards, and choosing again shows them all', async ({ page }) => {
  await page.goto('/app/finance/vendors');
  const cards = page.locator('section.ds-card.ds-banded[aria-labelledby^="vn-"]');
  await expect(cards.first()).toBeVisible();
  const all = await cards.count();
  const tile = page.getByRole('group', { name: 'Vendors summary' }).getByRole('button').first();
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await tile.click();
  await expect(cards).toHaveCount(all);
});

test('the IV-E dashboard: header drawing, program figures and the rail', async ({ page }) => {
  await page.goto('/app/eligibility');
  await expect(page.getByRole('heading', { level: 1, name: 'IV-E eligibility' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'IV-E program at a glance' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Avery Testcase' })).toBeVisible();
  await expect(await rail(page, 'IV-E at a glance')).toBeVisible();
  await expectAccessible(page);
});

const RECORDS: [string, RegExp, string][] = [
  [`/app/finance/runs/${PAYMENT_RUN.id}`, /^Maintenance run \d{4}-\d{2}/, 'Run sections'],
  [
    `/app/finance/receivables/providers/${ACCOUNT_PROVIDER}`,
    /^Accounts receivable · /,
    'Accounts receivable sections',
  ],
  [`/app/eligibility/determinations/${IVE_ROW.id}`, /^IV-E /, 'Determination sections'],
  [`/app/eligibility/assistance/${ASSISTANCE_ROW.id}`, / · /, 'Determination sections'],
  [
    `/app/esign/envelopes/${ESIGN_CERTIFICATE.envelopeId}/certificate`,
    /^Certificate of electronic signature/,
    'Certificate sections',
  ],
];

for (const [url, title, menu] of RECORDS)
  test(`record on the look kit: ${menu} (${url.split('/')[3]})`, async ({ page }) => {
    await page.goto(url);
    const h1 = page.getByRole('heading', { level: 1, name: title });
    await expect(h1).toBeVisible();
    await expect(page.locator('ds-record-header .ribbon.highlight')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Print/ }).first()).toBeVisible();
    await expect(page.locator('.ds-banded').first()).toBeVisible();
    await expect(page.locator('ds-section-menu .num').first()).toHaveText('1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expectAccessible(page);
  });

test('the run section menu moves to its section', async ({ page }) => {
  await page.goto(`/app/finance/runs/${PAYMENT_RUN.id}`);
  const menu = page.getByRole('navigation', { name: 'Run sections' });
  await menu.getByRole('button', { name: 'Payments' }).click();
  await expect(page.locator('#pay-h')).toBeFocused();
});
