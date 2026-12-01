import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { mockApi } from './mock-api';
import { WCAG_TAGS } from './axe';

/**
 * Increment 231 (OOH-D-32): the shared approval trail on the design-system page — a grid of the
 * requests and decisions of one record (requested on and by, status in words, approved or returned
 * on and by, justification, reason) whose scroll region is a focusable, named region; the loaded
 * trail shows the server's rows, and a refusal in words. Zero WCAG 2.2 AA violations at every
 * project width (desktop, tablets, 390 px). Synthetic data only.
 */
const SUBJECT = '00000000-0000-4000-8000-000000000231';
const TRAIL_URL = `**/api/v1/approvals/subjects/casework.placement/${SUBJECT}/trail`;
const LOADED = [
  {
    id: 'SYN-LOADED-1',
    kind: 'casework.placement',
    title: 'Placement · SYN-SC-26-00999',
    status: 'returned',
    requestedAt: '2026-11-03T14:00:00Z',
    requestedByName: 'SYN Worker Loaded',
    assignedToName: null,
    decidedAt: '2026-11-03T15:00:00Z',
    decidedByName: 'SYN Supervisor Loaded',
    justification: 'SYN: the kin home is near the school.',
    note: 'SYN: add the provider phone.',
  },
];

async function axeOn(page: Page, selector: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags([...WCAG_TAGS])
    .analyze();
  expect(results.violations).toEqual([]);
}

async function open(page: Page, trail: { status: number; json: unknown }): Promise<void> {
  await mockApi(page);
  await page.route(TRAIL_URL, (route) => route.fulfill(trail));
  await page.goto('/app/design-system');
  await expect(page.getByRole('heading', { level: 2, name: 'Approval trail (example)' })).toBeVisible();
}

test('the trail grid: each request and decision in words, a focusable scroll region', async ({ page }) => {
  await open(page, { status: 200, json: LOADED });
  const region = page.getByRole('region', { name: 'Example approval trail' });
  await expect(region).toHaveAttribute('tabindex', '0');
  const table = region.getByRole('table', { name: 'Example approval trail' });
  for (const header of [
    'Request',
    'Requested on',
    'Requested by',
    'Status',
    'Approved or returned on',
    'Approved or returned by',
    'Justification',
    'Reason',
  ])
    await expect(table.getByRole('columnheader', { name: header, exact: true })).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(table).toContainText('Returned to worker');
  await expect(table).toContainText('SYN: add the provider phone and the school transport plan.');
  await expect(table).toContainText('Waiting for approval');
  // The keyboard reaches the region (to scroll the columns at phone width).
  await region.focus();
  await expect(region).toBeFocused();
  await axeOn(page, '#ds-approval-trail');
});

test('the loaded trail shows the server rows', async ({ page }) => {
  await open(page, { status: 200, json: LOADED });
  const table = page
    .getByRole('region', { name: 'Example loaded approval trail' })
    .getByRole('table', { name: 'Example loaded approval trail' });
  await expect(table).toContainText('SYN Supervisor Loaded');
  await expect(table).toContainText('SYN: the kin home is near the school.');
  await expect(table).toContainText('Returned to worker');
  await axeOn(page, '#ds-approval-trail');
});

test('a refused trail says so in words and shows no rows', async ({ page }) => {
  await open(page, {
    status: 403,
    json: {
      code: 'FORBIDDEN',
      message: 'You do not have access to this record.',
      details: [],
      correlationId: 'synthetic-403',
    },
  });
  const region = page.getByRole('region', { name: 'Example loaded approval trail' });
  await expect(region).toContainText('You do not have access to the approval trail of this record.');
  await expect(region).not.toContainText('SYN Supervisor Loaded');
  await axeOn(page, '#ds-approval-trail');
});
