import * as SecureStore from 'expo-secure-store';
import { applyAppearancePreference, isAppearancePreference, type AppearancePreference } from '@/ui/appearance';

/**
 * Where the Theme choice is kept: the Keychain or Keystore, outside the encrypted CCWIS data, so the
 * lock and sign-in screens use it before the data is open. It is a setting of this phone, not case
 * data, so signing out keeps it. Readable after the phone's first unlock (a background start may run
 * before that, and then gets the default).
 */
const KEY = 'ccwis.appearance';
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

/**
 * Applies the saved choice when the app starts, read synchronously so the first screen is already
 * drawn in it. Anything unreadable is the default, the phone's own setting.
 */
export function applySavedAppearancePreference(): AppearancePreference {
  let saved: AppearancePreference = 'system';
  try {
    const raw = SecureStore.getItem(KEY, OPTIONS);
    if (isAppearancePreference(raw)) saved = raw;
  } catch {
    // The default.
  }
  applyAppearancePreference(saved);
  return saved;
}

/** The worker chose in More: applied at once, then kept for the next start. */
export async function chooseAppearancePreference(next: AppearancePreference): Promise<void> {
  applyAppearancePreference(next);
  await SecureStore.setItemAsync(KEY, next, OPTIONS);
}
