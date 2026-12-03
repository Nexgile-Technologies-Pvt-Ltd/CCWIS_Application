import { router, type Href } from 'expo-router';
import { setAlertsDevice } from '@/features/notifications';
import { LocationSink, setSafetyDevice } from '@/features/safety';
import { devicePlatform, launcher } from '@/platform/launcher';
import { emergencyLocator, locationTracker, setLocationSink } from '@/platform/location';
import { configureNotifications, nativePushToken, onNotificationOpened, onPushTokenChanged, visitReminders } from '@/platform/notifications';
import { appSession } from './app-session';

/**
 * Connects the safety and alerts features to the device (MOB-SAFE-01..03, MOB-GEO-01,
 * MOB-NOTE-01..03). Imported once by the root layout, so it runs at app start, also when the OS
 * starts the app in the background for a location update: importing src/platform/location.ts
 * defines the location task at module scope, as expo-task-manager requires.
 */

const backgroundCtx = () => appSession().backgroundSession()?.ctx ?? null;

// Points from the location task: written while the store is open (also behind the lock screen),
// otherwise held in memory until the next unlock.
const sink = new LocationSink(backgroundCtx);
setLocationSink((positions) => sink.deliver(positions));

setSafetyDevice({
  reminders: visitReminders,
  tracker: locationTracker,
  locator: emergencyLocator,
  launcher,
  platform: devicePlatform(),
  sink,
  storeOpen: () => appSession().backgroundSession() !== null,
});

setAlertsDevice({
  configure: configureNotifications,
  pushToken: nativePushToken,
  onOpened: onNotificationOpened,
  onTokenChanged: (listener) => onPushTokenChanged(() => listener()),
  // SessionController.reRegisterDevice() re-sends POST /mobile/devices with the new token.
  reRegister: async () => {
    const controller = appSession() as unknown as { reRegisterDevice?: () => Promise<boolean> };
    return controller.reRegisterDevice ? controller.reRegisterDevice() : false;
  },
  session: () => appSession().backgroundSession(),
  navigate: (href) => router.push(href as Href),
});
