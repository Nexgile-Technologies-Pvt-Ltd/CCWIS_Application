/**
 * What the safety feature needs from the device. The app passes the Expo adapters in
 * src/platform/ (location.ts, notifications.ts, linking.ts); tests pass fakes. Services never
 * import Expo modules (MobileApp/AGENTS.md).
 */

/** A position as the OS reports it; `time` is epoch ms. */
export interface Position {
  time: number;
  latitude: number;
  longitude: number;
  /** Radius of uncertainty in metres, when the OS gives one. */
  accuracy: number | null;
}

/** MOB-SAFE-01: the local reminder near the end of a visit (expo-notifications, works offline). */
export interface VisitReminders {
  /** Schedules the reminder; returns its id, or null when notifications are not allowed. */
  schedule(at: number, checkId: string): Promise<string | null>;
  cancel(reminderId: string): Promise<void>;
  /** Removes every visit reminder (sign-out or erase: the visits they belong to are gone). */
  cancelAll?(): Promise<void>;
}

/** MOB-SAFE-03: location during a field activity (expo-location with a background task). */
export interface LocationTracker {
  /** Starts updates for the activity; false when the worker or the OS refused permission. */
  start(activityId: string): Promise<boolean>;
  stop(): Promise<void>;
  isRunning(): Promise<boolean>;
}

/** MOB-SAFE-02: one position for the emergency control. */
export interface EmergencyLocator {
  /** The last position the OS knows, without waiting; null when none or not permitted. */
  lastKnown(): Promise<Position | null>;
  /** A fresh position within the timeout; null on timeout or refusal. */
  current(timeoutMs: number): Promise<Position | null>;
}

/** MOB-SAFE-02 calls and MOB-GEO-01 navigation hand-off (expo-linking). */
export interface Launcher {
  /** Opens the phone dialer with the number (tel:). */
  dial(number: string): Promise<boolean>;
  /** Opens a URL in the app that handles it (maps). */
  open(url: string): Promise<boolean>;
}

export type DevicePlatform = 'ios' | 'android';
