import { Platform } from 'react-native';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import * as LocalAuthentication from 'expo-local-authentication';
import type { DeviceRegistration } from '@/core/api/types';

/** What the app registers with CCWIS (API contract §10; MOB-SEC-04). */
export async function registrationInfo(deviceId: string, pushToken: string | null): Promise<DeviceRegistration> {
  const level = await LocalAuthentication.getEnrolledLevelAsync().catch(() => LocalAuthentication.SecurityLevel.NONE);
  const rooted = await Device.isRootedExperimentalAsync().catch(() => null);
  return {
    deviceId,
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    osVersion: Device.osVersion ?? String(Platform.Version),
    appVersion: appVersion(),
    model: Device.modelName ?? null,
    mdmId: null,
    pushToken,
    posture: {
      passcodeSet: level !== LocalAuthentication.SecurityLevel.NONE,
      rooted,
      // Platform attestation (Play Integrity / App Attest) needs a CCWIS challenge endpoint (C2 / MOB-SEC-04).
      attestation: null,
    },
  };
}

export function appVersion(): string {
  return Application.nativeApplicationVersion ?? '1.0.0';
}

/** Biometric hardware, enrolment and the unlock label. */
export async function biometricCapability(): Promise<{ available: boolean; label: string }> {
  let hardware = false;
  let enrolled = false;
  let types: LocalAuthentication.AuthenticationType[] = [];
  try {
    [hardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
  } catch {
    // No biometric support: the PIN is used.
  }
  const face = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
  // Android chooses an eligible method in its system prompt.
  const label = Platform.OS === 'ios' ? (face ? 'Face ID' : 'Touch ID') : 'fingerprint or face';
  return { available: hardware && enrolled, label };
}
