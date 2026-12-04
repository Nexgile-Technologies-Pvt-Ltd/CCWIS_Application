import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { appSession } from '@/runtime/app-session';
// Importing it also defines the OS background task at module scope (MOB-SYNC-07).
import { registerBackgroundSync } from '@/runtime/background-sync';
// Safety and alerts device wiring; also defines the location task at module scope (MOB-SAFE-03).
import '@/runtime/field-device';
import { SessionProvider, useOptionalAppSession, useSessionState } from '@/runtime/SessionProvider';
import { UnlockScreen } from '@/screens/auth/AuthScreens';
import { colors, navigationTheme } from '@/ui';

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
 * screen (so a quick inactivity lock keeps the worker's place and background sync keeps running,
 * MOB-AUTH-03, MOB-SYNC-07). Otherwise only the sign-in screens exist (MOB-AUTH-01, -04).
 */
function RootStack() {
  const state = useSessionState();
  const open = useOptionalAppSession();
  const appMounted = open !== null && (state.phase === 'unlocked' || state.phase === 'locked');
  const locked = appMounted && state.phase !== 'unlocked';

  useEffect(() => {
    if (state.phase !== 'starting') void SplashScreen.hideAsync().catch(() => undefined);
    if (state.phase === 'unlocked') void registerBackgroundSync();
  }, [state.phase]);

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

const styles = StyleSheet.create({ fill: { flex: 1 } });
