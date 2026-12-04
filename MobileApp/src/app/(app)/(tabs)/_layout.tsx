import type { ColorValue } from 'react-native';
import { Tabs } from 'expo-router';
import { useSyncStatus } from '@/runtime/SessionProvider';
import { colors, font, Icon, NavigationHeader, useLayout, type IconName } from '@/ui';

function icon(name: IconName) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Icon name={name} color={String(color)} size={size} />;
  };
}

/** My Day, Cases, Sync and More. On tablets the labels sit beside the icons. */
export default function TabsLayout() {
  const status = useSyncStatus();
  const layout = useLayout();
  const attention = status?.counts.attention ?? 0;
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelPosition: layout.isTablet ? 'beside-icon' : 'below-icon',
        tabBarLabelStyle: { ...font('500'), fontSize: 13, letterSpacing: 0.1 },
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.divider },
        headerTransparent: false,
        header: ({ options, route }) => <NavigationHeader title={options.title ?? route.name} />,
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'My Day', headerShown: false, tabBarIcon: icon('calendar-today') }} />
      <Tabs.Screen name="cases" options={{ title: 'Cases', tabBarIcon: icon('briefcase-outline') }} />
      <Tabs.Screen
        name="sync"
        options={{
          title: 'Sync',
          tabBarIcon: icon('sync'),
          tabBarBadge: attention > 0 ? attention : undefined,
          tabBarAccessibilityLabel: attention > 0 ? `Sync, ${attention} need attention` : 'Sync',
        }}
      />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('menu') }} />
    </Tabs>
  );
}
