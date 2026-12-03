import * as SecureStore from 'expo-secure-store';
import type { SecureKeyStore } from '@/core/security/keys';

/**
 * Keychain / Keystore (Spec, tech §4.4). Entries are bound to this device (THIS_DEVICE_ONLY), so a
 * backup restored elsewhere cannot open the data. The biometric copy of the data key uses its own
 * keychain service, as expo-secure-store requires for `requireAuthentication` (Docs: SecureStore).
 */
const BIOMETRIC_SERVICE = 'ccwis-field-biometric';

function options(o?: { requireAuthentication?: boolean; prompt?: string }): SecureStore.SecureStoreOptions {
  if (o?.requireAuthentication)
    return {
      requireAuthentication: true,
      keychainService: BIOMETRIC_SERVICE,
      keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
      ...(o.prompt ? { authenticationPrompt: o.prompt } : {}),
    };
  return { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
}

export const secureKeyStore: SecureKeyStore = {
  get: (key, o) => SecureStore.getItemAsync(key, options(o)),
  set: (key, value, o) => SecureStore.setItemAsync(key, value, options(o)),
  delete: (key, o) => SecureStore.deleteItemAsync(key, options(o)),
};

export async function biometricStorageAvailable(): Promise<boolean> {
  try {
    return SecureStore.canUseBiometricAuthentication();
  } catch {
    return false;
  }
}
