import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import type { DevicePlatform, Launcher } from '@/features/safety/ports';

/**
 * expo-linking (Expo SDK 58: openURL) for MOB-SAFE-02 calls (tel:, which opens the dialer with the
 * number; the worker presses Call) and the MOB-GEO-01 hand-off to the maps app.
 */
export const launcher: Launcher = {
  async dial(number) {
    try {
      await Linking.openURL(`tel:${number}`);
      return true;
    } catch {
      return false;
    }
  },
  async open(url) {
    try {
      await Linking.openURL(url);
      return true;
    } catch {
      return false;
    }
  },
};

/** Opens this app's page in the system Settings (to allow location or notifications). */
export async function openAppSettings(): Promise<boolean> {
  try {
    await Linking.openSettings();
    return true;
  } catch {
    return false;
  }
}

export function devicePlatform(): DevicePlatform {
  return Platform.OS === 'ios' ? 'ios' : 'android';
}
