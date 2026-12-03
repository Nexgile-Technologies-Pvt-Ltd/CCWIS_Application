import { Platform } from 'react-native';
import * as ScreenCapture from 'expo-screen-capture';

/**
 * Screen protection (MOB-SEC-06): no screenshots or screen recording of case data (Android
 * FLAG_SECURE; iOS blanks recordings), and a blur over the app in the iOS app switcher.
 */
export async function protectScreens(): Promise<void> {
  try {
    await ScreenCapture.preventScreenCaptureAsync('ccwis-field');
    if (Platform.OS === 'ios') await ScreenCapture.enableAppSwitcherProtectionAsync(1);
  } catch {
    // Not available (for example in a simulator); the lock screen still hides case data.
  }
}
