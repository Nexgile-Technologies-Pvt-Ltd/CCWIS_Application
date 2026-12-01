import { expect, type Page, test } from '@playwright/test';
import { PERSON_PROFILE } from './fixtures-person';
import { SESSION } from './fixtures-session';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 158 (F5): the person page's "Duplicates and merges" tab, the merge dialog (a supervisor
 * merges, a caseworker requests), the merge history with Unmerge, and the merged-record banner.
 * Zero WCAG 2.1 AA violations. Synthetic data only.
 */
const DUPLICATE = {
  id: '01960000-0000-7000-8000-000000000158',
  personNumber: 'P-26-00158',
  givenName: 'Avery',
  familyName: 'Testcase',
  birthDate: PERSON_PROFILE.birthDate,
  birthDateEstimated: false,
  sex: PERSON_PROFILE.sex,
  county: null,
  score: 97,
};
const MERGE = {
  id: '01960000-0000-7000-8000-00000000a158',
  version: 1,
  status: 'merged',
  survivor: { id: PERSON_PROFILE.id, personNumber: PERSON_PROFILE.personNumber, name: 'Avery Testcase' },
  merged: { id: DUPLICATE.id, personNumber: DUPLICATE.personNumber, name: 'Avery Testcase' },
  reason: 'SYN: the same child typed at a second call',
  requestedAt: '2026-10-30T15:00:00.000Z',
  requestedByName: 'SYN Case Worker',
  requestedToName: 'SYN Case Supervisor',
  decisionNote: null,
  mergedAt: '2026-10-30T16:00:00.000Z',
  mergedByName: 'SYN Case Supervisor',
  unmergeReason: null,
  unmergedAt: null,
  unmergedByName: null,
  moves: [
    { module: 'intake', table: 'intake.report_participant', moved: 1, retired: 1 },
    { module: 'finance', table: 'finance.payment', moved: 3, retired: 0 },
  ],
};

async function mockMerge(page: Page, opts: { canMerge: boolean; merged?: boolean }) {
  await mockApi(page);
  const sent: { path: string; body: unknown; ifMatch?: string }[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/v1', '');
    if (path === '/platform/session')
      return route.fulfill({
        json: {
          ...SESSION,
          permissions: {
            ...SESSION.permissions,
            ...(opts.canMerge ? { 'person.person.merge': 'use' } : {}),
          },
        },
      });
    if (path === `/persons/${PERSON_PROFILE.id}/profile` && opts.merged)
      return route.fulfill({
        json: {
          ...PERSON_PROFILE,
          mergedIntoId: DUPLICATE.id,
          mergedInto: { id: DUPLICATE.id, personNumber: DUPLICATE.personNumber, name: 'Avery Testcase' },
        },
      });
    if (path === `/persons/${PERSON_PROFILE.id}/duplicates`) return route.fulfill({ json: [DUPLICATE] });
    if (path === `/persons/${PERSON_PROFILE.id}/merges`) return route.fulfill({ json: [MERGE] });
    if (path === '/users')
      return route.fulfill({ json: [{ id: 'syn-sup-1', displayName: 'SYN Case Supervisor' }] });
    if (req.method() === 'POST' && path.startsWith('/persons/merge')) {
      sent.push({ path, body: req.postDataJSON(), ifMatch: req.headers()['if-match'] });
      return route.fulfill({ status: 201, json: { id: MERGE.id, status: 'merged' } });
    }
    return route.fallback();
  });
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Avery( SYN Middle)? Testcase/);
  return sent;
}

test('a supervisor sees the possible duplicates and the history, and merges', async ({ page }) => {
  const sent = await mockMerge(page, { canMerge: true });
  await page.getByRole('tab', { name: 'Duplicates and merges' }).click();
  await expect(page.getByRole('cell', { name: DUPLICATE.personNumber, exact: true })).toBeVisible();
  await expect(page.getByText(/intake: 1 moved, 1 duplicate retired; finance: 3 moved/)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: /^Merge Avery Testcase P-26-00158/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Merge person records' });
  await expect(dialog.getByRole('radio', { name: /this record/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Merge', exact: true }).click();
  await expect(dialog.getByText('Say why these records are the same person.')).toBeVisible();
  await dialog.getByLabel(/Why are they the same person/).fill('SYN: same date of birth and Medicaid number');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Merge', exact: true }).click();
  await expect(page.getByText('The records were merged.')).toBeVisible();
  expect(sent[0]).toMatchObject({
    path: '/persons/merges',
    body: { survivorId: PERSON_PROFILE.id, mergedId: DUPLICATE.id },
  });
});

test('a supervisor unmerges with a reason (If-Match)', async ({ page }) => {
  const sent = await mockMerge(page, { canMerge: true });
  await page.getByRole('tab', { name: 'Duplicates and merges' }).click();
  await page.getByRole('button', { name: 'Unmerge…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Undo the merge' });
  await dialog.getByLabel(/Why is the merge being undone/).fill('SYN: they are twins');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Unmerge', exact: true }).click();
  await expect(page.getByText(/The merge was undone/)).toBeVisible();
  expect(sent[0]).toMatchObject({ path: `/persons/merges/${MERGE.id}/unmerge`, ifMatch: '1' });
});

test('a caseworker requests a merge from a chosen supervisor; no Unmerge', async ({ page }) => {
  const sent = await mockMerge(page, { canMerge: false });
  await page.getByRole('tab', { name: 'Duplicates and merges' }).click();
  await expect(page.getByRole('button', { name: 'Unmerge…' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Merge Avery Testcase/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Request a merge' });
  await dialog.getByRole('radio', { name: /P-26-00158/ }).check();
  await dialog.getByLabel(/Why are they the same person/).fill('SYN: same child');
  await dialog.getByLabel('Send to supervisor').selectOption('syn-sup-1');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText('The merge request was sent for approval.')).toBeVisible();
  expect(sent[0]).toMatchObject({
    path: '/persons/merge-requests',
    body: { survivorId: DUPLICATE.id, mergedId: PERSON_PROFILE.id, supervisorId: 'syn-sup-1' },
  });
});

test('a merged record shows the banner, links to the survivor and offers no merge', async ({ page }) => {
  await mockMerge(page, { canMerge: true, merged: true });
  const banner = page.getByRole('alert').filter({ hasText: 'Merged record' });
  await expect(banner).toBeVisible();
  await expect(page.getByRole('link', { name: /Avery Testcase \(P-26-00158\)/ })).toHaveAttribute(
    'href',
    `/app/persons/${DUPLICATE.id}`,
  );
  await expect(page.getByRole('button', { name: 'Change the profile' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Duplicates and merges' }).click();
  await expect(page.getByRole('heading', { name: 'Possible duplicates' })).toHaveCount(0);
  await expectAccessible(page);
});
