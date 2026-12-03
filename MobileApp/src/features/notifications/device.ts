import type { UnlockedSession } from '@/runtime/session';

/**
 * The device pieces the alerts feature uses. src/runtime/field-device.ts sets them from
 * src/platform/notifications.ts and expo-router when the app starts; Node tests set fakes.
 */
export interface AlertsDevice {
  /** Foreground behaviour and Android channels; safe to call more than once. */
  configure(): Promise<void>;
  /** The native APNs or FCM token, or null (not allowed, simulator, offline). */
  pushToken(): Promise<string | null>;
  /** Opened notifications: the one that launched the app, then any opened later. Returns an unsubscribe. */
  onOpened(listener: (data: Record<string, unknown>) => void): () => void;
  /** The OS replaced the push token. Returns an unsubscribe. */
  onTokenChanged(listener: () => void): () => void;
  /** Registers the device with CCWIS again (new token); false when offline or no store is open. */
  reRegister(): Promise<boolean>;
  /** The open store (unlocked, or locked with background sync), or null after sign-out or erase. */
  session(): UnlockedSession | null;
  /** Moves the app to a screen (an Expo Router href). */
  navigate(href: string): void;
}

let device: AlertsDevice | null = null;

export function setAlertsDevice(next: AlertsDevice | null): void {
  device = next;
}

export function alertsDevice(): AlertsDevice | null {
  return device;
}
