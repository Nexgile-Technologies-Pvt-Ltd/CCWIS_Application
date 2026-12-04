import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import type { EmergencyLocator, LocationTracker, Position } from '@/features/safety/ports';
import { SAFETY_PLACEHOLDERS } from '@/features/safety/settings';

/**
 * expo-location and expo-task-manager (Expo SDK 58) for MOB-SAFE-02 and MOB-SAFE-03. Location is
 * asked for when first needed (MA11 b) and recorded only between check-in and check-out of a visit
 * the worker consented for (MOB-SEC-11); updates stop at check-out. On Android a foreground-service
 * notification shows while updates run (app.json: isAndroidForegroundServiceEnabled); on iOS the
 * blue background-location indicator shows.
 */

export const LOCATION_TASK = 'ccwis-field-visit-location';

type Sink = (positions: Position[]) => Promise<unknown>;
let sink: Sink | null = null;
const early: Position[] = [];

/** The shell connects the safety feature's LocationSink here once the app has started. */
export function setLocationSink(next: Sink | null): void {
  sink = next;
  if (next && early.length) void next(early.splice(0, early.length));
}

const toPosition = (l: Location.LocationObject): Position => ({
  time: l.timestamp,
  latitude: l.coords.latitude,
  longitude: l.coords.longitude,
  accuracy: l.coords.accuracy,
});

// Must be defined at module load, in the global scope (TaskManager.defineTask docs): when the OS
// starts the app in the background for a location update, no component is mounted.
TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  const positions = data.locations.map(toPosition);
  if (sink) await sink(positions);
  else early.push(...positions.slice(-200));
});

async function foregroundGranted(prompt: boolean): Promise<boolean> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted) return true;
  if (!prompt || !current.canAskAgain) return false;
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

export const locationTracker: LocationTracker = {
  async start() {
    if (!(await foregroundGranted(true))) return false;
    // Background permission keeps updates coming with the phone in a pocket; without it, the app
    // records only while open (still within the visit).
    const background = await Location.getBackgroundPermissionsAsync();
    if (!background.granted && background.canAskAgain) await Location.requestBackgroundPermissionsAsync().catch(() => undefined);
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)) return true;
    await Location.startLocationUpdatesAsync(LOCATION_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: SAFETY_PLACEHOLDERS.locationTimeIntervalMs,
      distanceInterval: SAFETY_PLACEHOLDERS.locationDistanceMeters,
      showsBackgroundLocationIndicator: true,
      pausesUpdatesAutomatically: false,
      foregroundService: {
        notificationTitle: 'Visit in progress',
        notificationBody: 'Your location is shared with your supervisor until you check out.',
      },
    });
    return true;
  },
  async stop() {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  },
  async isRunning() {
    return Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
  },
};

export const emergencyLocator: EmergencyLocator = {
  async lastKnown() {
    if (!(await foregroundGranted(false))) return null;
    const l = await Location.getLastKnownPositionAsync().catch(() => null);
    return l ? toPosition(l) : null;
  },
  async current(timeoutMs) {
    // After the call has started the worker can be asked (first use, MA11 b).
    if (!(await foregroundGranted(true))) return null;
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
    const fix = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
      .then(toPosition)
      .catch(() => null);
    return Promise.race([fix, timeout]);
  },
};

/**
 * C19 (MOB-GEO-02, MOB-GEO-03): where the worker is now, once, when they ask for tasks or homes by
 * distance. Asked for at that moment (MA11 b); the position stays on the device, is not recorded
 * and is not sent anywhere. A fix from the last two minutes is used when there is one. Null when
 * location is refused or no fix comes within the time.
 */
export async function hereOnce(timeoutMs = 10_000): Promise<{ latitude: number; longitude: number } | null> {
  if (!(await foregroundGranted(true))) return null;
  const recent = await Location.getLastKnownPositionAsync({ maxAge: 120_000 }).catch(() => null);
  if (recent) return { latitude: recent.coords.latitude, longitude: recent.coords.longitude };
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
  const fix = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
    .then((l) => ({ latitude: l.coords.latitude, longitude: l.coords.longitude }))
    .catch(() => null);
  return Promise.race([fix, timeout]);
}
