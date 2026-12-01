import { expect, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { NOTIFICATION_PAGE, NOTIFICATION_PREFERENCES, NOTIFICATIONS } from './fixtures-notifications';
import { CASE } from './fixtures-cps-ir';
import { mockApi } from './mock-api';

/**
 * Increment 162 (BR-NOTIF-001; CJAMS Notifications inbox; page `work-notification-preferences`):
 * the inbox with its two tabs, read/unread filter, selection and bulk actions; opening a
 * notification marks it read and goes to the record; the bell counts unread; the preferences page.
 * Synthetic data only.
 */
test('notification inbox: tabs, filter, selection, mark read and open (increment 162)', async ({ page }) => {
  const posted: { path: string; body: unknown }[] = [];
  await mockApi(page);
  await page.route('**/api/v1/notifications/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (route.request().method() !== 'POST') return route.fallback();
    posted.push({ path, body: route.request().postDataJSON() });
    if (path.endsWith('/open'))
      return route.fulfill({ status: 201, json: { id: NOTIFICATIONS[0]!.id, link: NOTIFICATIONS[0]!.link } });
    return route.fulfill({ status: 201, json: { changed: 1, unread: 0 } });
  });
  await page.goto('/app/notifications');
  await expect(page.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'System alerts' })).toHaveAttribute('aria-selected', 'true');
  const table = page.getByRole('table', { name: 'System alerts' });
  await expect(table.getByRole('link', { name: /^Overdue: Face-to-face contact/ })).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(1 + NOTIFICATION_PAGE.items.length);
  await expect(page.getByRole('button', { name: 'Notifications, 1 unread' })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('checkbox', { name: 'Select all on this page' }).check();
  await page.getByRole('button', { name: 'Mark read' }).click();
  await expect(page.getByText('1 notification marked read.')).toBeVisible();
  expect(posted[0]).toEqual({ path: '/notifications/read', body: { ids: NOTIFICATIONS.map((n) => n.id) } });

  await page.getByRole('tab', { name: 'Alerts from external entities' }).click();
  await expect(page.getByRole('table', { name: 'Alerts from external entities' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('tab', { name: 'System alerts' }).click();

  await page.getByRole('link', { name: /^Overdue: Face-to-face contact/ }).click();
  await expect(page).toHaveURL(new RegExp(`/app/investigation/cases/${CASE.id}`));
  expect(posted.at(-1)?.path).toBe(`/notifications/${NOTIFICATIONS[0]!.id}/open`);
});

test('the bell lists the latest notifications and links to the inbox (increment 162)', async ({ page }) => {
  await mockApi(page);
  await page.goto('/app/notifications/preferences');
  await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  const panel = page.getByRole('region', { name: 'Notifications' });
  await expect(panel.getByRole('link', { name: /Unread: Overdue: Face-to-face/ })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'All notifications' })).toHaveAttribute(
    'href',
    '/app/notifications',
  );
  await expectAccessible(page);
});

test('notification preferences: required types stay on; quiet hours; saves with the version (increment 162)', async ({
  page,
}) => {
  let saved: { body: unknown; ifMatch: string | undefined } | null = null;
  await mockApi(page);
  await page.route('**/api/v1/notifications/preferences', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    saved = { body: route.request().postDataJSON(), ifMatch: route.request().headers()['if-match'] };
    return route.fulfill({ json: { ...NOTIFICATION_PREFERENCES, version: 2 } });
  });
  await page.goto('/app/notifications/preferences');
  await expect(page.getByRole('heading', { name: 'Notification preferences', level: 1 })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'In-app: Overdue' })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: 'In-app: Overdue' })).toBeChecked();
  await expect(page.getByLabel('From')).toHaveValue('22:00');
  await expectAccessible(page);
  await page.getByRole('checkbox', { name: 'In-app: Assignment' }).uncheck();
  await page.getByRole('combobox', { name: 'E-mail: Assignment' }).selectOption('daily');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByText('Your preferences are saved.')).toBeVisible();
  expect(saved).toMatchObject({
    ifMatch: '1',
    body: {
      types: {
        assignment: { inApp: false, email: 'daily' },
        'timer-overdue': { inApp: true, email: 'immediate' },
      },
      quietStart: '22:00',
      quietEnd: '07:00',
    },
  });
  await expectAccessible(page);
});
