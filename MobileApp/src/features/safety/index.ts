import type { FeatureModule } from '../types';
import { registerSafetyHandlers } from './handlers';
import { SAFETY_MIGRATIONS } from './repo';

/**
 * Feature module: worker safety, location and navigation (MOB-SAFE-01..03, MOB-GEO-01).
 * Migration ids use the prefix "safety-". MOB-GEO-02 and MOB-GEO-03 are blocked on address
 * coordinates (C19) and are not built.
 */
export const safetyFeature: FeatureModule = {
  id: 'safety',
  migrations: SAFETY_MIGRATIONS,
  registerHandlers: registerSafetyHandlers,
};

export * from './checkins';
export * from './emergency';
export * from './location';
export * from './navigation';
export type { DevicePlatform, EmergencyLocator, Launcher, LocationTracker, Position, VisitReminders } from './ports';
export { SAFETY_PLACEHOLDERS, EMERGENCY_NUMBER } from './settings';
export * as safetyRepo from './repo';
