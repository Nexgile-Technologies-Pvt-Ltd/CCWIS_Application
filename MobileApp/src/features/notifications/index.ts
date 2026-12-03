import { routes } from '../routes';
import type { FeatureModule } from '../types';
import { unreadCount } from './alerts';
import { alertsDevice, type AlertsDevice } from './device';
import { openedNotificationHref } from './opened';

/**
 * Alerts (MOB-NOTE-01..03). No migrations or command types of its own: CCWIS notifications arrive
 * with each sync (core notification table), and pushes only wake the app. MOB-NOTE-04 (court
 * hearing changes) needs CCWIS server change C15 and is not built.
 *
 * Screens: src/app/(app)/alerts/. The device pieces (push token, opened notifications, navigation)
 * come from src/runtime/field-device.ts.
 */

let listening = false;
let reRegisterPending = false;

function reRegister(d: AlertsDevice): void {
  d.reRegister().then(
    (ok) => {
      reRegisterPending = !ok;
    },
    () => {
      reRegisterPending = true;
    },
  );
}

export const notificationsFeature: FeatureModule = {
  id: 'notifications',
  migrations: [],
  registerHandlers: () => undefined,

  menuLinks: [{ key: 'alerts', label: 'Alerts', icon: 'bell-outline', href: routes.alerts(), order: 5, badge: (ctx) => unreadCount(ctx.db) }],

  /** The token CCWIS registers for this device (POST /mobile/devices, MOB-NOTE-02). */
  async pushToken() {
    return (await alertsDevice()?.pushToken()) ?? null;
  },

  async onUnlocked() {
    const d = alertsDevice();
    if (!d) return;
    // A token change that could not reach CCWIS (offline, store closed) is sent after unlock.
    if (reRegisterPending) reRegister(d);
    if (listening) return;
    listening = true;
    await d.configure().catch(() => undefined);
    d.onTokenChanged(() => reRegister(d));
    // Also delivers the notification that started the app, now that the store is open.
    d.onOpened((data) => {
      openedNotificationHref(d.session(), data).then(
        (href) => {
          if (href) d.navigate(href);
        },
        // The store closed in between (sign-out): nothing to open.
        () => undefined,
      );
    });
  },
};

export * from './alerts';
export * from './push';
export * from './opened';
export { setAlertsDevice, alertsDevice, type AlertsDevice } from './device';
