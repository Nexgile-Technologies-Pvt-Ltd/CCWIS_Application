import { StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SyncStatusBar } from '@/screens/shell/SyncStatusBar';
import { colors, headerTitleStyle } from '@/ui';

/**
 * Every app screen sits under the sync status bar (MOB-SYNC-01). The bar takes the top safe area,
 * so the screens below it get a top inset of zero.
 */
export default function AppLayout() {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.fill}>
      <SyncStatusBar topInset={insets.top} />
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        <Stack
          screenOptions={{
            headerBackButtonDisplayMode: 'minimal',
            headerTintColor: colors.primary,
            headerTitleStyle,
            headerStyle: { backgroundColor: colors.surface },
            contentStyle: { backgroundColor: colors.background },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="case/[kind]/[id]" options={{ title: 'Case' }} />
          <Stack.Screen name="person/[id]" options={{ title: 'Person' }} />
          <Stack.Screen name="search" options={{ title: 'Search' }} />
          <Stack.Screen name="sync/conflict/[id]" options={{ title: 'Choose a version' }} />
        </Stack>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, backgroundColor: colors.background } });
