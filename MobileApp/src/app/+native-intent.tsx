/**
 * The sign-in redirect (ccwisfield://auth/callback) is handled by expo-auth-session, not by a
 * screen: send it to the app's start so the router never shows "not found" (MOB-AUTH-01).
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (path.includes('auth/callback')) return '/';
    return path;
  } catch {
    return '/';
  }
}
