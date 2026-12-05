import { KeyboardAvoidingView, View } from 'react-native';
import { Stack, useSegments } from 'expo-router';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { FloatingNavigation } from '@/screens/shell/FloatingNavigation';
import { SyncAttentionBanner } from '@/screens/shell/SyncStatus';
import { makeStyles, NavigationHeader, useColors } from '@/ui';
import { ScrollRestorationProvider } from '@/ui/components/RestorableScrollView';

/**
 * The signed-in stack reserves the system inset and shares one bottom navigation across its screens.
 */
export default function AppLayout() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const drawingSignature = segments.at(-1) === 'draw-signature';
  const inCamera = segments.at(-2) === 'media' && segments.at(-1) === 'camera';
  return (
    <View style={styles.fill}>
      {drawingSignature ? null : (
        <View style={{ paddingTop: insets.top }}>
          <SyncAttentionBanner />
        </View>
      )}
      <SafeAreaInsetsContext.Provider value={drawingSignature ? insets : { ...insets, top: 0 }}>
        <ScrollRestorationProvider>
          <Stack
            screenOptions={{
              headerTransparent: false,
              header: ({ back, navigation, options, route }) => (
                <NavigationHeader
                  title={options.title ?? route.name}
                  onBack={back ? navigation.goBack : undefined}
                />
              ),
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="case/[kind]/[id]" options={{ title: 'Case' }} />
            <Stack.Screen name="person/[id]" options={{ title: 'Person' }} />
            <Stack.Screen name="forms/assessments/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="search" options={{ title: 'Search' }} />
            <Stack.Screen name="map" options={{ title: 'Homes on a map' }} />
            <Stack.Screen name="sync/conflict/[id]" options={{ title: 'Choose a version' }} />
          </Stack>
        </ScrollRestorationProvider>
      </SafeAreaInsetsContext.Provider>
      <KeyboardAvoidingView behavior="padding" enabled={!inCamera} style={inCamera ? styles.hidden : undefined}>
        <FloatingNavigation />
      </KeyboardAvoidingView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  fill: { flex: 1, backgroundColor: colors.background },
  hidden: { display: 'none' },
}));
