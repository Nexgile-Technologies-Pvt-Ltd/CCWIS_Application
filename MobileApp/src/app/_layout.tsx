import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, ThemeProvider, usePathname, useRouter, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { appSession } from '@/runtime/app-session';
import { routes } from '@/features/routes';
// Importing it also defines the OS background task at module scope (MOB-SYNC-07).
import { registerBackgroundSync } from '@/runtime/background-sync';
// Safety and alerts device wiring; also defines the location task at module scope (MOB-SAFE-03).
import '@/runtime/field-device';
import { SessionProvider, useOptionalAppSession, useSessionController, useSessionState } from '@/runtime/SessionProvider';
import { UnlockScreen } from '@/screens/auth/AuthScreens';
import { Button, colors, EmptyState, navigationTheme, space } from '@/ui';

// Completes the sign-in redirect when the browser hands back to the app (MOB-AUTH-01).
WebBrowser.maybeCompleteAuthSession();
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider controller={appSession()}>
        <StatusBar style="dark" />
        <ThemeProvider value={navigationTheme}>
          <RootStack />
        </ThemeProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}

/**
 * The app screens mount while the encrypted store is open: unlocked, or locked behind the unlock
 * screen so background sync keeps running (MOB-AUTH-03, MOB-SYNC-07). Otherwise only the sign-in
 * screens exist (MOB-AUTH-01, -04).
 */
function RootStack() {
  const state = useSessionState();
  const open = useOptionalAppSession();
  const router = useRouter();
  const pathname = usePathname();
  const previousPhase = useRef(state.phase);
  const appMounted = open !== null && (state.phase === 'unlocked' || state.phase === 'locked');
  const locked = appMounted && state.phase !== 'unlocked';

  const startFailed = state.phase === 'starting' && state.message !== null;

  useEffect(() => {
    if (state.phase !== 'starting' || startFailed) void SplashScreen.hideAsync().catch(() => undefined);
    if (state.phase === 'unlocked') void registerBackgroundSync();
  }, [state.phase, startFailed]);

  useEffect(() => {
    const justUnlocked = previousPhase.current === 'locked' && state.phase === 'unlocked';
    previousPhase.current = state.phase;
    const myDay = routes.myDay() as Href;
    if (!justUnlocked || pathname === myDay) return;

    // Return to the existing tabs when a detail screen is open.
    if (router.canDismiss()) router.dismissTo(myDay);
    else router.replace(myDay);
  }, [pathname, router, state.phase]);

  if (startFailed) return <StartProblem message={state.message ?? ''} />;
  if (state.phase === 'starting') return null;
  return (
    <View style={styles.fill}>
      <View
        style={styles.fill}
        importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={locked}
      >
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
          <Stack.Protected guard={appMounted}>
            <Stack.Screen name="(app)" />
          </Stack.Protected>
          <Stack.Protected guard={!appMounted}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
        </Stack>
      </View>
      {locked ? (
        <View style={StyleSheet.absoluteFill}>
          <UnlockScreen />
        </View>
      ) : null}
    </View>
  );
}

/** The Keychain or Keystore did not answer at start: say so instead of keeping the splash screen. */
function StartProblem({ message }: { message: string }) {
  const controller = useSessionController();
  return (
    <View style={styles.problem}>
      <EmptyState icon="shield-alert-outline" title="The app could not start">
        {message}
      </EmptyState>
      <Button label="Try again" onPress={() => void controller.start()} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  problem: { flex: 1, justifyContent: 'center', padding: space.lg, backgroundColor: colors.background },
});
