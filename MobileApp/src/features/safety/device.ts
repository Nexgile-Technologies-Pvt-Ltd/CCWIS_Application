import type { LocationSink } from './location';
import type { DevicePlatform, EmergencyLocator, Launcher, LocationTracker, VisitReminders } from './ports';

/**
 * The device pieces the safety screens and session hooks use. src/runtime/field-device.ts sets them
 * from the Expo adapters in src/platform/ when the app starts; Node tests set fakes or leave them
 * unset (then reminders, tracking and calls are skipped and the services still save and queue).
 */
export interface SafetyDevice {
  reminders: VisitReminders;
  tracker: LocationTracker;
  locator: EmergencyLocator;
  launcher: Launcher;
  platform: DevicePlatform;
  /** Where the background location task hands its points. */
  sink: LocationSink;
  /** Whether the encrypted store is still open (unlocked, or locked with background sync). */
  storeOpen(): boolean;
}

let device: SafetyDevice | null = null;

export function setSafetyDevice(next: SafetyDevice | null): void {
  device = next;
}

export function safetyDevice(): SafetyDevice | null {
  return device;
}
