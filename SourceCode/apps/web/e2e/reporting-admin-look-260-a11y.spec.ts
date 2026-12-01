import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { AFCARS_RUN } from './fixtures-afcars';
import { NYTD_RUN } from './fixtures-nytd';
import { QA_CYCLE, QA_REVIEW_SUBMITTED } from './fixtures-qa';
import { mockApi, PACKAGES } from './mock-api';
import { showRail } from './rail';

/**
 * Increment 260 (look kit rollout, reporting and administration): AFCARS, NYTD and QA lists and
 * records, the administration home, organisation units, interfaces and configuration changes on
 * the kit. List pages: the page header with its drawing and navy primary action, the KPI row, the
 * status tiles and pills, and the rail (donut, priority alerts, recent activity). Record pages: the
 * breadcrumb, the header card with the orange accent, pills, fact strip and Print, the numbered
 * section menu and banded sections. Zero WCAG 2.2 AA violations at 1440, 1024, 768 and 390, with
 * the clock fixed at 2026-11-05 15:00 UTC. Synthetic data only.
 */
test.describe.configure({ timeout: 90_000 });

const FIXED_NOW = Date.parse('2026-11-05T15:00:00.000Z');

async function open(page: Page, path: string, h1: string | RegExp): Promise<void> {
  if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(FIXED_NOW);
  await mockApi(page);
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible({ timeout: 20_000 });
}

const rail = (page: Page, label: string) => page.getByRole('complementary', { name: label });

test('AFCARS: header, KPI row, status pills and the rail', async ({ page }) => {
  await open(page, '/app/reporting/afcars', 'AFCARS');
  await expect(
    page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Workspace' }),
  ).toBeVisible();
  await expect(page.getByRole('group', { name: 'AFCARS files at a glance' })).toBeVisible();
  await expect(page.locator('section.ds-banded[aria-labelledby="runs-h"]')).toBeVisible();
  await showRail(page, 'AFCARS at a glance');
  const r = rail(page, 'AFCARS at a glance');
  await expect(r.getByRole('heading', { name: 'Files by status' })).toBeVisible();
  await expect(r.getByRole('heading', { name: /Recent files/ })).toBeVisible();
  await expect(r.getByRole('heading', { name: /Priority alerts/ })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Generate a file', exact: true }).click();
  await expect(page.getByLabel('Report period', { exact: true })).toBeFocused();
});

test('an AFCARS file: header card, numbered sections, banded cards', async ({ page }) => {
  await open(page, `/app/reporting/afcars/${AFCARS_RUN.id}`, /AFCARS file/);
  const header = page.getByRole('region', { name: /^AFCARS file/ });
  await expect(header.getByRole('button', { name: 'Print' })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Send for approval' })).toBeVisible();
  await expect(header.getByText('Records to correct', { exact: true })).toBeVisible();
  await expect(page.locator('section.ds-banded[aria-labelledby="q-h"]')).toBeVisible();
  await expectAccessible(page);
});

test('NYTD: the files to send grouped Overdue / Coming up, and the rail', async ({ page }) => {
  await open(page, '/app/reporting/nytd', 'NYTD');
  await expect(page.getByRole('heading', { name: 'Files to send' })).toBeVisible();
  await expect(page.getByText('Due in 9 days')).toBeVisible();
  await expect(page.getByRole('group', { name: 'NYTD files at a glance' })).toBeVisible();
  await showRail(page, 'NYTD at a glance');
  await expect(
    rail(page, 'NYTD at a glance').getByRole('heading', { name: 'Files by status' }),
  ).toBeVisible();
  await expectAccessible(page);
});

test('an NYTD file: header card with Print and banded sections', async ({ page }) => {
  await open(page, `/app/reporting/nytd/${NYTD_RUN.id}`, /NYTD file/);
  await expect(
    page.getByRole('region', { name: /^NYTD file/ }).getByRole('button', { name: 'Print' }),
  ).toBeVisible();
  await expect(page.locator('section.ds-banded[aria-labelledby="nytd-p-h"]')).toBeVisible();
  await expectAccessible(page);
});

test('QA case reviews: KPI row, pills, cycles by status and my alerts', async ({ page }) => {
  await open(page, '/app/reporting/qa', 'QA case reviews');
  await expect(page.getByRole('group', { name: 'My reviews at a glance' })).toBeVisible();
  await showRail(page, 'QA at a glance');
  const r = rail(page, 'QA at a glance');
  await expect(r.getByRole('heading', { name: 'Cycles by status' })).toBeVisible();
  await expect(r.getByRole('heading', { name: /My recent reviews/ })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'New cycle' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
});

test('a QA cycle and a QA review: header cards and the numbered section menu', async ({ page }) => {
  await open(page, `/app/reporting/qa/${QA_CYCLE.id}`, new RegExp(QA_CYCLE.name));
  await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sampled cases' })).toBeVisible();
  await expectAccessible(page);
  await page.goto(`/app/reporting/qa/reviews/${QA_REVIEW_SUBMITTED.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('QA review');
  await page.getByRole('button', { name: 'Go to the decision' }).click();
  await expect(page.locator('#qrv-d')).toBeFocused();
  await expectAccessible(page);
});

test('administration home: KPI tiles from the lists and the rail', async ({ page }) => {
  await open(page, '/app/admin', 'Administration');
  await expect(page.getByRole('group', { name: 'Administration at a glance' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Organisation units' })).toBeVisible();
  await showRail(page, 'Administration at a glance');
  const r = rail(page, 'Administration at a glance');
  await expect(r.getByRole('link', { name: /Changes waiting for approval/ })).toBeVisible();
  await expect(r.getByRole('heading', { name: /Recent interface activity/ })).toBeVisible();
  await expectAccessible(page);
});

test('organisation units and interfaces on the kit', async ({ page }) => {
  await open(page, '/app/admin/org-units', 'Organisation units');
  await expect(page.getByRole('group', { name: 'Structure at a glance' })).toBeVisible();
  await showRail(page, 'Organisation at a glance');
  await expect(
    rail(page, 'Organisation at a glance').getByRole('heading', { name: 'Units by level' }),
  ).toBeVisible();
  await expectAccessible(page);
  await page.goto('/app/admin/interfaces');
  await expect(page.getByRole('group', { name: 'Exchanges at a glance' })).toBeVisible();
  await showRail(page, 'Interfaces at a glance');
  const r = rail(page, 'Interfaces at a glance');
  await expect(r.getByRole('heading', { name: 'Interfaces by status' })).toBeVisible();
  await expectAccessible(page);
});

test('configuration changes: the list rail and the package header card', async ({ page }) => {
  await open(page, '/app/admin/change-packages', 'Configuration changes');
  await expect(page.getByRole('group', { name: 'Change packages at a glance' })).toBeVisible();
  await showRail(page, 'Configuration changes at a glance');
  await expect(
    rail(page, 'Configuration changes at a glance').getByRole('link', { name: /Waiting for approval/ }),
  ).toBeVisible();
  await expectAccessible(page);
  await page.goto(`/app/admin/change-packages/${PACKAGES[0]?.id}`);
  const header = page.getByRole('region', { name: 'SYN case type: CPS' });
  await expect(header.getByRole('button', { name: 'Print' })).toBeVisible();
  await expect(header.getByText('Items', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Package contents' })).toBeVisible();
  await expectAccessible(page);
});
