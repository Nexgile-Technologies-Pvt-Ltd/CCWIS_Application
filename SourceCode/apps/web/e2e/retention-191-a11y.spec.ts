import { expect, type Page, test } from '@playwright/test';
import { RETENTION_DUE } from './fixtures-cps-ar';
import { PERSONS } from './fixtures-cps-ir';
import { mockApi, SESSION } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 191 (scenario re-walk): APX-21 retention dates per maltreator and the date that made the
 * record due; APX-23 "Show expunged cases" on the CPS case list and in the basic search; F3 back to
 * the retention review after a whole-record expungement. Zero WCAG 2.1 AA violations. The API is
 * mocked (the commands are covered by the API tests). Synthetic data only.
 */
const MALTREATOR_KEPT = 'syn-person-kept-0001';
const PARTIAL = {
  ...RETENTION_DUE,
  expungementEligibleOn: '2051-11-02',
  participants: [
    ...RETENTION_DUE.participants,
    {
      personId: MALTREATOR_KEPT,
      roles: ['alleged-maltreator'],
      person: { ...PERSONS.parent, id: MALTREATOR_KEPT, givenName: 'Rowan', familyName: 'Syntest' },
    },
  ],
  retention: {
    state: 'due' as const,
    eligibleOn: '2051-11-02',
    heldBy: null,
    dueOn: '2026-11-01',
    partial: true,
    dueAllegationIds: ['al-1'],
    maltreators: [
      { personId: PERSONS.parent.id, retentionOn: '2026-11-01', allegationIds: ['al-1'], due: true },
      { personId: MALTREATOR_KEPT, retentionOn: '2051-11-02', allegationIds: ['al-2'], due: false },
    ],
  },
};
const WHOLE = {
  ...RETENTION_DUE,
  retention: { ...RETENTION_DUE.retention, dueOn: '2026-09-01', partial: false, dueAllegationIds: ['al-1'] },
};
const holder = {
  ...SESSION,
  permissions: { ...SESSION.permissions, 'investigation.expunged.read': 'use' },
};

async function mockRetention(page: Page, session: unknown = SESSION, seen: URL[] = []) {
  await mockApi(page);
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/platform/session') return route.fulfill({ json: session });
    if (path === `/investigation/cases/${RETENTION_DUE.id}`) return route.fulfill({ json: PARTIAL });
    if (path === '/investigation/expungement-review')
      return route.fulfill({
        json: [
          { id: PARTIAL.id, caseNumber: PARTIAL.caseNumber, disposition: 'indicated', ...PARTIAL.retention },
        ],
      });
    if (path === '/investigation/cases') seen.push(url);
    if (path === '/search') {
      seen.push(url);
      return route.fulfill({ json: { available: false, hits: [], page: 1, pageSize: 20, hasMore: false } });
    }
    return route.fallback();
  });
}

test('the retention review shows the date that made the record due and what is expunged (APX-21)', async ({
  page,
}) => {
  await mockRetention(page);
  await page.goto('/app/investigation');
  await page.getByRole('tab', { name: 'Retention review' }).click();
  await expect(page.getByRole('cell', { name: 'Nov 1, 2026' })).toBeVisible();
  await expect(page.getByRole('cell', { name: /1 allegation\(s\); the rest are kept/ })).toBeVisible();
  await expectAccessible(page);
});

test('the case page shows each maltreator’s retention date and the due date (APX-21)', async ({ page }) => {
  await mockRetention(page);
  await page.goto(`/app/investigation/cases/${RETENTION_DUE.id}`);
  const table = page.getByRole('table', { name: 'Retention by alleged maltreator' });
  await expect(table).toBeVisible();
  await expect(table.getByRole('cell', { name: 'Due for expungement' })).toBeVisible();
  await expect(table.getByRole('cell', { name: 'Kept' })).toBeVisible();
  await expect(page.getByText(/retention period ended on Nov 1, 2026/)).toBeVisible();
  await expect(page.getByText(/rest of the record is kept until Nov 2, 2051/)).toBeVisible();
  await expectAccessible(page);
});

test('after a whole-record expungement the user is back on the retention review with the message (F3)', async ({
  page,
}) => {
  await mockRetention(page);
  await page.route('**/api/v1/investigation/cases/*/transitions/expunge-retention', (route) =>
    route.fulfill({ status: 201, json: { id: RETENTION_DUE.id, status: 'expunged' } }),
  );
  await page.route(`**/api/v1/investigation/cases/${RETENTION_DUE.id}`, (route) =>
    route.fulfill({ json: WHOLE }),
  );
  await page.goto(`/app/investigation/cases/${RETENTION_DUE.id}`);
  await page.getByLabel(/Review note/).fill('SYN retention review note');
  await page.getByRole('button', { name: /Record expungement \(retention period ended\)/ }).click();
  await expect(page).toHaveURL(/\/app\/investigation$/);
  await expect(page.getByText('Expungement recorded: retention period ended.')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Retention review' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('That did not work')).toHaveCount(0);
  await expectAccessible(page);
});

test('"Show expunged cases" on the CPS case list, for holders only (APX-23)', async ({ page }) => {
  const seen: URL[] = [];
  await mockRetention(page, holder, seen);
  await page.goto('/app/investigation');
  const box = page.getByRole('checkbox', { name: 'Show expunged cases' });
  await box.check();
  await expect.poll(() => seen.some((u) => u.searchParams.get('expunged') === 'true')).toBe(true);
  await expectAccessible(page);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await mockRetention(page);
  await page.goto('/app/investigation');
  await expect(page.getByRole('tab', { name: 'My cases' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Show expunged cases' })).toHaveCount(0);
});

test('the basic search passes "Show expunged cases" to the case list (APX-23)', async ({ page }) => {
  const seen: URL[] = [];
  await mockRetention(
    page,
    { ...holder, permissions: { ...holder.permissions, 'search.global.read': 'read' } },
    seen,
  );
  await page.goto('/app/search?q=CPS-26&expunged=true');
  await expect
    .poll(() =>
      seen.some(
        (u) => u.pathname.endsWith('/investigation/cases') && u.searchParams.get('expunged') === 'true',
      ),
    )
    .toBe(true);
  await expectAccessible(page);
});
