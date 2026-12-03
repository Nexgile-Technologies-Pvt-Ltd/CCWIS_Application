import { SessionController } from './session';
import { appConfig } from './config';
import { allHandlers, featureUnsent, fileStep, onFeaturesLocked, onFeaturesPulled, onFeaturesUnlocked, pushToken, serviceHooks } from '@/features/registry';
import { deviceCrypto } from '@/platform/crypto';
import { deleteDatabaseFile, openEncryptedDatabase } from '@/platform/database';
import { appVersion, registrationInfo } from '@/platform/device';
import { vaultFiles } from '@/platform/files';
import { createOidcClient } from '@/platform/oidc';
import { secureKeyStore } from '@/platform/secure-store';

let controller: SessionController | null = null;

/**
 * The app's one session, built from the platform adapters (src/platform) and the features
 * (src/features/registry.ts). Module scope, so OS background tasks reach the same session.
 */
export function appSession(): SessionController {
  if (controller) return controller;
  const cfg = appConfig();
  controller = new SessionController({
    keyStore: secureKeyStore,
    crypto: deviceCrypto,
    openDatabase: openEncryptedDatabase,
    deleteDatabase: deleteDatabaseFile,
    files: vaultFiles,
    oidc: createOidcClient(cfg),
    fetch: (input, init) => fetch(input, init),
    apiBaseUrl: cfg.apiBaseUrl,
    appVersion: appVersion(),
    handlers: allHandlers,
    hooks: serviceHooks,
    fileStep,
    registration: async (deviceId) => registrationInfo(deviceId, await pushToken()),
    extraUnsent: featureUnsent,
    onPulled: onFeaturesPulled,
    onUnlocked: (s) => onFeaturesUnlocked(s),
    onLocked: () => onFeaturesLocked(),
  });
  return controller;
}
