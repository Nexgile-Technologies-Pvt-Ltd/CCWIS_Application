import { Tabs } from 'expo-router';
import { NavigationHeader, useColors } from '@/ui';

/** Keep tab history and screen state. The signed-in layout renders the shared bar. */
export default function TabsLayout() {
  const colors = useColors();
  return (
    <Tabs
      tabBar={() => null}
      screenOptions={{
        headerTransparent: false,
        header: ({ options, route }) => <NavigationHeader title={options.title ?? route.name} />,
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'My Day', headerShown: false }} />
      <Tabs.Screen name="cases" options={{ title: 'Cases' }} />
      <Tabs.Screen name="sync" options={{ title: 'Sync' }} />
      <Tabs.Screen name="more" options={{ title: 'More' }} />
    </Tabs>
  );
}
