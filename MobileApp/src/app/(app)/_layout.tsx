import { View } from 'react-native';
import { Stack, useSegments } from 'expo-router';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SyncStatusBar } from '@/screens/shell/SyncStatusBar';
import { makeStyles, NavigationHeader, useColors } from '@/ui';
import { ScrollRestorationProvider } from '@/ui/components/RestorableScrollView';

/**
 * Every app screen sits under the sync status bar (MOB-SYNC-01). The bar takes the top safe area,
 * so the screens below it get a top inset of zero.
 */
export default function AppLayout() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const drawingSignature = segments.at(-1) === 'draw-signature';
  return (
    <View style={styles.fill}>
      {drawingSignature ? null : <SyncStatusBar topInset={insets.top} />}
      <SafeAreaInsetsContext.Provider value={drawingSignature ? insets : { ...insets, top: 0 }}>
        <ScrollRestorationProvider>
          <Stack
            screenOptions={{
              headerTransparent: false,
              header: ({ back, navigation, options, route }) => (
                <NavigationHeader title={options.title ?? route.name} onBack={back ? navigation.goBack : undefined} />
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
    </View>
  );
}

const useStyles = makeStyles((colors) => ({ fill: { flex: 1, backgroundColor: colors.background } }));
