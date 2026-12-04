import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import { CHANNELS, reminderData, type ChannelSpec } from '@/features/notifications/push';
import { REMINDER_TEXT } from '@/features/safety/checkins';
import type { VisitReminders } from '@/features/safety/ports';

/**
 * expo-notifications (Expo SDK 58) for MOB-NOTE-02..04 and MOB-SAFE-01: Android channels, the
 * foreground behaviour, the native APNs/FCM token CCWIS sends pushes to (API contract §10:
 * getDevicePushTokenAsync), opened notifications, and the local visit reminder (DATE trigger).
 * Nothing here shows case data (MOB-SEC-05).
 */

async function setChannel(c: ChannelSpec): Promise<void> {
  await Notifications.setNotificationChannelAsync(c.id, {
    name: c.name,
    description: c.description,
    importance: c.importance === 'high' ? AndroidImportance.HIGH : AndroidImportance.DEFAULT,
    // Defence in depth for D15: Android hides the content on a locked screen.
    lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
  });
}

/** Call once at start-up, before any notification arrives. */
export async function configureNotifications(): Promise<void> {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    await setChannel(CHANNELS.alerts);
    await setChannel(CHANNELS.safety);
  }
}

/** Asks once, when first needed (MA11 b); false when the worker declined. */
export async function ensureNotificationPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

/**
 * How long device registration waits for the push token. iOS answers registerForRemoteNotifications
 * only once it reaches APNs (and the worker may leave the permission question open), so without a
 * limit the device would not register at all while offline. A token that comes later is sent then
 * (onPushTokenChanged).
 */
const PUSH_TOKEN_WAIT_MS = 10_000;

/** The native APNs or FCM token for POST /mobile/devices, or null (not permitted, simulator, no network, no answer in time). */
export async function nativePushToken(): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PUSH_TOKEN_WAIT_MS);
  });
  try {
    return await Promise.race([deviceToken(), late]);
  } finally {
    clearTimeout(timer);
  }
}

async function deviceToken(): Promise<string | null> {
  try {
    if (!(await ensureNotificationPermission())) return null;
    const t = await Notifications.getDevicePushTokenAsync();
    return typeof t.data === 'string' ? t.data : null;
  } catch {
    return null;
  }
}

/** The OS can rotate the token; the shell registers the device again with the new one. */
export function onPushTokenChanged(listener: (token: string) => void): () => void {
  const sub = Notifications.addPushTokenListener((t) => {
    if (typeof t.data === 'string') listener(t.data);
  });
  return () => sub.remove();
}

/**
 * Opened notifications: the one that launched the app (cold start) and any opened later. The
 * listener gets only the notification's data; route it with pushTarget().
 */
export function onNotificationOpened(listener: (data: Record<string, unknown>) => void): () => void {
  const last = Notifications.getLastNotificationResponse();
  if (last) {
    listener(last.notification.request.content.data ?? {});
    Notifications.clearLastNotificationResponse();
  }
  const sub = Notifications.addNotificationResponseReceivedListener((r) => listener(r.notification.request.content.data ?? {}));
  return () => sub.remove();
}

/** MOB-SAFE-01: the local reminder near the end of a visit; works with no connection. */
export const visitReminders: VisitReminders = {
  async schedule(at, checkId) {
    if (!(await ensureNotificationPermission())) return null;
    return Notifications.scheduleNotificationAsync({
      content: { title: REMINDER_TEXT.title, body: REMINDER_TEXT.body, data: reminderData(checkId) },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNELS.safety.id },
    });
  },
  async cancel(reminderId) {
    await Notifications.cancelScheduledNotificationAsync(reminderId);
  },
  async cancelAll() {
    // Visit reminders are the only notifications the app schedules on the device.
    await Notifications.cancelAllScheduledNotificationsAsync();
  },
};
