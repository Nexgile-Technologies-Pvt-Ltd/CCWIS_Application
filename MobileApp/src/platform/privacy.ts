import Constants from 'expo-constants';
import { Platform } from 'react-native';
import * as ScreenCapture from 'expo-screen-capture';

/**
 * Screen protection (MOB-SEC-06): no screenshots or screen recording of case data (Android
 * FLAG_SECURE; iOS blanks recordings), and a blur over the app in the iOS app switcher.
 *
 * End-to-end test builds (app.config.ts, CCWIS_E2E=1) leave it off so the CI test run can save what
 * each screen showed. app.config.ts refuses that flag in a production build.
 */
export function isE2eBuild(): boolean {
  return Constants.expoConfig?.extra?.['e2e'] === true;
}

export async function protectScreens(): Promise<void> {
  if (isE2eBuild()) return;
  try {
    await ScreenCapture.preventScreenCaptureAsync('ccwis-field');
    if (Platform.OS === 'ios') await ScreenCapture.enableAppSwitcherProtectionAsync(1);
  } catch {
    // Not available (for example in a simulator); the lock screen still hides case data.
  }
}

/**
 * Screen protection while one screen is open (the body diagram, MOB-BODY-10, MOB-SEC-06). Off in
 * end-to-end test builds, like protectScreens. The choice is fixed for the build, so hook order never changes.
 */
export const useScreenProtection: (key: string) => void = isE2eBuild() ? () => undefined : ScreenCapture.usePreventScreenCapture;
