import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Build variants. Production (APP_VARIANT=production, set by the EAS production profile) talks to
 * CCWIS over HTTPS only. Development builds may also reach a local CCWIS (API and Keycloak) over
 * plain HTTP on the emulator host (10.0.2.2), the simulator (localhost) or the local network.
 */
/**
 * Release builds run R8. WorkManager (used by expo-background-task) creates its Room database by
 * reflection, and with AGP 9 R8 removed that constructor: the release app crashed at launch with
 * NoSuchMethodException WorkDatabase_Impl.<init> (found by the device tests in maestro/).
 */
const PROGUARD_RULES = '-keep class * extends androidx.room.RoomDatabase { <init>(); }';

export default ({ config }: ConfigContext): ExpoConfig => {
  const production = process.env.APP_VARIANT === 'production';
  const plugins = (config.plugins ?? []).filter((p) => (Array.isArray(p) ? p[0] : p) !== 'expo-build-properties');
  plugins.push(['expo-build-properties', { android: { usesCleartextTraffic: !production, extraProguardRules: PROGUARD_RULES } }]);
  const extra = { ...(config.extra ?? {}) };
  // End-to-end test builds (CCWIS_E2E=1, the Maestro jobs in CI) keep screenshots on so the test run
  // can record each screen. Never in a production build: screen protection stays on there (MOB-SEC-06).
  if (process.env.CCWIS_E2E === '1') {
    if (production) throw new Error('CCWIS_E2E=1 is for test builds only and cannot be combined with APP_VARIANT=production.');
    extra['e2e'] = true;
  }
  if (production) {
    extra['ccwis'] = {
      ...(extra['ccwis'] as object),
      apiBaseUrl: process.env.EXPO_PUBLIC_CCWIS_API_URL,
      issuer: process.env.EXPO_PUBLIC_CCWIS_ISSUER,
    };
  }
  return {
    ...(config as ExpoConfig),
    name: production ? 'CCWIS Field' : 'CCWIS Field (dev)',
    plugins,
    extra,
    ios: {
      ...config.ios,
      infoPlist: {
        ...(config.ios?.infoPlist ?? {}),
        ...(production ? {} : { NSAppTransportSecurity: { NSAllowsArbitraryLoads: true, NSAllowsLocalNetworking: true } }),
      },
    },
  };
};
