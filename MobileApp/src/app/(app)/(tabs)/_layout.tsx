import { View, type ColorValue } from 'react-native';
import { Tabs } from 'expo-router';
import { useSyncStatus } from '@/runtime/SessionProvider';
import { font, Icon, type IconName, makeStyles, NavigationHeader, radius, useColors, useLayout } from '@/ui';

function icon(name: IconName) {
  return function TabIcon({ color, size, focused }: { color: ColorValue; size: number; focused: boolean }) {
    const styles = useStyles();
    return (
      <View style={[styles.icon, focused && styles.active]}>
        <Icon name={name} color={String(color)} size={size} />
      </View>
    );
  };
}

/** My Day, Cases, Sync and More. On tablets the labels sit beside the icons. */
export default function TabsLayout() {
  const colors = useColors();
  const styles = useStyles();
  const status = useSyncStatus();
  const layout = useLayout();
  const attention = status?.counts.attention ?? 0;
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelPosition: layout.isTablet ? 'beside-icon' : 'below-icon',
        tabBarLabelStyle: { ...font('600'), fontSize: 12, letterSpacing: 0.1 },
        tabBarStyle: styles.bar,
        tabBarBadgeStyle: styles.badge,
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

const useStyles = makeStyles((colors) => ({
  bar: { backgroundColor: colors.surface, borderTopColor: colors.divider },
  icon: { minWidth: 40, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  active: { backgroundColor: colors.primaryLight },
  badge: { backgroundColor: colors.error, color: colors.onError },
}));
