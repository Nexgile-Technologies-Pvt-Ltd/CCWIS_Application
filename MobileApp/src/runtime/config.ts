import Constants from 'expo-constants';

/**
 * Where the app finds CCWIS (API contract §2, §11). Values come from app.config.ts `extra.ccwis`;
 * EXPO_PUBLIC_CCWIS_API_URL and EXPO_PUBLIC_CCWIS_ISSUER override them for a build. The defaults are
 * a local CCWIS on the development computer as the Android emulator reaches it (10.0.2.2): the API on
 * port 3000 and Keycloak on port 8080. Production builds use HTTPS (MOB-SEC-07); plain HTTP is allowed
 * only in development builds.
 */
export interface AppConfig {
  apiBaseUrl: string;
  issuer: string;
  clientId: string;
  scheme: string;
  redirectPath: string;
}

export function appConfig(): AppConfig {
  const extra = (Constants.expoConfig?.extra?.['ccwis'] ?? {}) as Partial<AppConfig>;
  const scheme = Array.isArray(Constants.expoConfig?.scheme) ? Constants.expoConfig?.scheme[0] : Constants.expoConfig?.scheme;
  return {
    apiBaseUrl: process.env.EXPO_PUBLIC_CCWIS_API_URL ?? extra.apiBaseUrl ?? 'http://10.0.2.2:3000/api/v1',
    issuer: process.env.EXPO_PUBLIC_CCWIS_ISSUER ?? extra.issuer ?? 'http://10.0.2.2:8080/realms/ccwis',
    clientId: extra.clientId ?? 'ccwis-mobile',
    scheme: scheme ?? 'ccwisfield',
    redirectPath: extra.redirectPath ?? 'auth/callback',
  };
}
