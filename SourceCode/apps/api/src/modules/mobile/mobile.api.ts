/**
 * Public contract of the `mobile` module: the CCWIS Field mobile app's API under /api/v1/mobile
 * (technical documentation §6.1; Documents/Mobile App/API_CONTRACT.md). The app keeps its own
 * encrypted SQLite store; this module serves its briefcase and runs its commands through the
 * owning modules' services (INVESTIGATION_FIELD, CASEWORK_FIELD, FIELD_DOCUMENTS).
 */

/**
 * Permissions (technical documentation C2). Access to the app is `mobile.app.use`, granted through
 * roles; no product role holds it by default (§12.4: rollout gives it to a pilot role).
 */
export const MOBILE_PERMISSIONS = {
  use: 'mobile.app.use',
  manageDevices: 'mobile.device.manage',
} as const;

/** The header naming the device the app registered (API contract §2). */
export const DEVICE_HEADER = 'x-device-id';

/** Audit entity type of a registered device. */
export const DEVICE_RECORD = 'mobile.device';
