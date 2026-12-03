/**
 * Push alerts on the device (MOB-NOTE-02 new assignment, MOB-NOTE-03 emergency report; MOB-NOTE-04
 * court changes waits for C15). CCWIS sends them through APNs and FCM once its push channel exists
 * (server change C10). A push only wakes the app: it carries no case data (MOB-SEC-05; architecture
 * §2 "APNs and FCM: wake the app to sync; no case data in any push"), and on a locked screen it says
 * only that there is a new item (decision D15, as the specification recommends). Opening it syncs
 * and shows the item after unlock.
 *
 * Plain TypeScript: src/platform/notifications.ts applies it with expo-notifications.
 */

/** Android notification channels (Expo SDK 58 Notifications: setNotificationChannelAsync). */
export interface ChannelSpec {
  id: string;
  name: string;
  importance: 'high' | 'default';
  description: string;
}

export const CHANNELS = {
  /** CCWIS alerts: assignments and emergency reports, delivered at once (BA1072). */
  alerts: { id: 'ccwis-alerts', name: 'CCWIS alerts', importance: 'high', description: 'New assignments and emergency reports.' },
  /** Local visit reminders (MOB-SAFE-01). */
  safety: { id: 'visit-safety', name: 'Visit safety', importance: 'high', description: 'Reminders to check out of a visit.' },
} as const satisfies Record<string, ChannelSpec>;

/** The only text a push shows on a locked screen (D15 recommendation); CCWIS sets it in the push. */
export const LOCKED_SCREEN_TEXT = 'New item';

/** Where the app goes when the worker opens a notification. */
export type PushTarget = { screen: 'alerts' } | { screen: 'safety'; checkId: string | null };

/**
 * Reads a notification's data. Local visit reminders carry `{ kind: "safety-reminder", checkId }`;
 * anything else is a CCWIS push and opens Alerts after a sync. Nothing in the data is shown.
 */
export function pushTarget(data: Record<string, unknown> | null | undefined): PushTarget {
  if (data && data['kind'] === 'safety-reminder') return { screen: 'safety', checkId: typeof data['checkId'] === 'string' ? data['checkId'] : null };
  return { screen: 'alerts' };
}

/** Whether a push needs a sync before the target can show (CCWIS pushes do; local reminders do not). */
export function needsSync(target: PushTarget): boolean {
  return target.screen === 'alerts';
}

/** Data for a local visit reminder: ids only. */
export function reminderData(checkId: string): Record<string, unknown> {
  return { kind: 'safety-reminder', checkId };
}
