import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { SESSION } from './fixtures-session';
import { mockApi } from './mock-api';

/**
 * C12 (CCWIS Field mobile app): the mobile devices page (revoke, wipe) and the sync exception queue
 * (MOB-SYNC-04). Synthetic workers and devices only.
 */
const DEVICES = [
  {
    deviceId: '019a0000-0000-7000-8000-000000000001',
    userId: '019a0000-0000-7000-8000-0000000000a1',
    workerName: 'SYN Worker One',
    platform: 'android',
    osVersion: '15',
    appVersion: '1.0.0',
    model: 'SYN Pixel',
    status: 'active',
    pendingCount: 3,
    registeredAt: '2026-12-01T15:00:00Z',
    lastContactAt: '2026-12-04T15:00:00Z',
    version: 0,
  },
  {
    deviceId: '019a0000-0000-7000-8000-000000000002',
    userId: '019a0000-0000-7000-8000-0000000000a2',
    workerName: 'SYN Worker Two',
    platform: 'ios',
    osVersion: '18.2',
    appVersion: '1.0.0',
    model: 'SYN iPhone',
    status: 'revoked',
    pendingCount: 0,
    registeredAt: '2026-11-20T15:00:00Z',
    lastContactAt: '2026-12-02T15:00:00Z',
    version: 1,
  },
];

const ITEM = {
  id: '019a0000-0000-7000-8000-0000000000e1',
  reason: 'access-lost',
  commandType: 'contact.record',
  caseKind: 'cps',
  caseId: '019a0000-0000-7000-8000-0000000000c1',
  workerName: 'SYN Worker One',
  deviceId: DEVICES[0]!.deviceId,
  queuedAt: '2026-12-04T14:00:00Z',
  readable: true,
  supervisorAction: null,
  resolvedAt: null,
  resolvedByName: null,
};

async function asMobileAdmin(page: Page) {
  await page.route('**/api/v1/platform/session', (route) =>
    route.fulfill({
      json: {
        ...SESSION,
        permissions: {
          ...SESSION.permissions,
          'mobile.device.manage': 'use',
          'workflow.workload.read': 'read',
        },
      },
    }),
  );
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await asMobileAdmin(page);
});

test('mobile devices: the list, and revoking asks first (C12)', async ({ page }) => {
  const posted: string[] = [];
  await page.route('**/api/v1/mobile/admin/devices', (route) =>
    route.fulfill({ json: { devices: DEVICES } }),
  );
  await page.route('**/api/v1/mobile/admin/devices/*/revoke', (route) => {
    posted.push(route.request().url());
    return route.fulfill({ json: { ...DEVICES[0], status: 'revoked', version: 1 } });
  });
  await page.goto('/app/admin/mobile-devices');
  await expect(page.getByRole('heading', { level: 1, name: 'Mobile devices' })).toBeVisible();
  await expect(page.getByText('SYN Worker One')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revoke the device of SYN Worker Two' })).toBeDisabled();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Revoke the device of SYN Worker One' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Revoke this device?' });
  await expect(dialog).toContainText('3 items on it had not reached CCWIS');
  // The dialog fades in; check its colours once it has (axe reads the faded colours mid-way).
  await page
    .locator('dialog[open]')
    .evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Revoke device' }).click();
  await expect(page.getByText('The device of SYN Worker One is revoked.')).toBeVisible();
  expect(posted).toHaveLength(1);
});

test('mobile sync exceptions: the supervisor reads the item and records what was done (C12)', async ({
  page,
}) => {
  let resolved: unknown = null;
  await page.route('**/api/v1/mobile/admin/exceptions?state=open', (route) =>
    route.fulfill({ json: { items: resolved ? [] : [ITEM] } }),
  );
  await page.route(`**/api/v1/mobile/admin/exceptions/${ITEM.id}`, (route) =>
    route.fulfill({
      json: {
        ...ITEM,
        item: {
          type: 'contact.record',
          recordId: '019a0000-0000-7000-8000-0000000000f1',
          capturedAt: '2026-12-04T13:30:00Z',
          payload: { type: 'face-to-face', narrative: 'SYN: visited the family at home after reassignment.' },
        },
      },
    }),
  );
  await page.route(`**/api/v1/mobile/admin/exceptions/${ITEM.id}/resolve`, (route) => {
    resolved = route.request().postDataJSON();
    return route.fulfill({
      json: { ...ITEM, supervisorAction: 'recorded', resolvedAt: '2026-12-04T16:00:00Z' },
    });
  });
  await page.goto('/app/work/sync-exceptions');
  await expect(page.getByRole('heading', { level: 1, name: 'Mobile sync exceptions' })).toBeVisible();
  await expect(page.getByText('Lost access while offline')).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Open the contact note from SYN Worker One' }).click();
  await expect(page.getByText('SYN: visited the family at home after reassignment.')).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("The case's new worker recorded it").check();
  await page.getByLabel('Note (optional)').fill('SYN: recorded by the new worker.');
  await page.getByRole('button', { name: 'Mark as resolved' }).click();
  await expect(page.getByText('The contact note from SYN Worker One is resolved.')).toBeVisible();
  expect(resolved).toEqual({ action: 'recorded', note: 'SYN: recorded by the new worker.' });
});
