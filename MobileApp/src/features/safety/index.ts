import { routes } from '../routes';
import type { FeatureModule } from '../types';
import { resumeSafety } from './checkins';
import { safetyDevice } from './device';
import { registerSafetyHandlers } from './handlers';
import { openVisitTask } from './overview';
import { SAFETY_MIGRATIONS } from './repo';

/**
 * Feature module: worker safety, location and navigation (MOB-SAFE-01..03, MOB-GEO-01).
 * Migration ids use the prefix "safety-". MOB-GEO-02 and MOB-GEO-03 are blocked on address
 * coordinates (C19) and are not built.
 *
 * Screens: src/app/(app)/safety/ (visit safety with the emergency control, check-in, directions).
 * The device pieces (reminders, location, dialer, maps) come from src/runtime/field-device.ts.
 */
export const safetyFeature: FeatureModule = {
  id: 'safety',
  migrations: SAFETY_MIGRATIONS,
  registerHandlers: registerSafetyHandlers,

  caseActions: (c) => [
    { key: 'safety-check-in', label: 'Check in to a visit', icon: 'map-marker-check-outline', href: routes.checkIn(c.kind, c.id), order: 20 },
    { key: 'safety-directions', label: 'Directions', icon: 'directions', href: routes.directions(c.kind, c.id), order: 30 },
  ],

  menuLinks: [{ key: 'safety', label: 'Visit safety and emergency', icon: 'shield-account-outline', href: routes.safety(), order: 10 }],

  async myDayTasks(ctx) {
    const t = await openVisitTask(ctx);
    return t ? [{ key: 'safety-open-visit', href: routes.safety(), ...t }] : [];
  },

  async onUnlocked(s) {
    const d = safetyDevice();
    if (!d) return;
    // Points the OS delivered while the store was closed, then tracking for a visit still open.
    await d.sink.flush().catch(() => 0);
    await resumeSafety(s.ctx, { tracker: d.tracker, reminders: d.reminders });
  },

  onLocked() {
    const d = safetyDevice();
    // A lock keeps the store open and the visit goes on. Once the store is gone (sign-out or erase)
    // nothing on the device belongs to a visit any more: stop location and the reminders.
    if (!d || d.storeOpen()) return;
    void d.tracker.stop().catch(() => undefined);
    void d.reminders.cancelAll?.().catch(() => undefined);
    d.sink.clear();
  },
};

export * from './checkins';
export * from './emergency';
export * from './location';
export * from './navigation';
export * from './overview';
export { setSafetyDevice, safetyDevice, type SafetyDevice } from './device';
export type { DevicePlatform, EmergencyLocator, Launcher, LocationTracker, Position, VisitReminders } from './ports';
export { SAFETY_PLACEHOLDERS, EMERGENCY_NUMBER } from './settings';
export * as safetyRepo from './repo';
