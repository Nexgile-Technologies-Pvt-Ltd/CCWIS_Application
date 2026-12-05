import { useState } from 'react';
import { usePathname, useRouter, type Href } from 'expo-router';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { routes } from '@/features/routes';
import { isE2eBuild } from '@/platform/privacy';
import { elevation, Icon, makeStyles, MIN_TOUCH, radius, space, Text, useColors, useToneColors } from '@/ui';
import { useSyncStatusView } from './SyncStatus';

const iconFrameHeight = 32;

const destinations = [
  { name: 'index', label: 'My Day', href: routes.myDay(), icon: 'calendar-today' },
  { name: 'cases', label: 'Cases', href: routes.cases(), icon: 'briefcase-outline' },
  { name: 'sync', label: 'Sync', href: routes.syncCenter(), icon: 'sync' },
  { name: 'more', label: 'More', href: routes.more(), icon: 'menu' },
] as const;

// Direct links can open a detail before the tabs navigator has mounted.
const sectionTabs: Record<string, (typeof destinations)[number]['name']> = {
  case: 'cases',
  person: 'cases',
  forms: 'cases',
  visits: 'cases',
  media: 'cases',
  'body-diagram': 'cases',
  sync: 'sync',
  alerts: 'more',
  safety: 'more',
};

/** Primary navigation shared by the signed-in stack, with its own space below the screen. */
const TEST_BUILD = isE2eBuild();

export function FloatingNavigation() {
  const colors = useColors();
  const styles = useStyles();
  const router = useRouter();
  const pathname = usePathname();
  const currentTab = destinations.find((tab) => tab.href === pathname)?.name;
  const [lastTab, setLastTab] = useState(currentTab);
  if (currentTab && currentTab !== lastTab) setLastTab(currentTab);
  const activeTab = currentTab ?? lastTab ?? sectionTabs[pathname.split('/')[1] ?? ''] ?? 'index';
  const { fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { view, description } = useSyncStatusView();
  const statusTone = useToneColors()[view.compactTone];
  const marginHorizontal = Math.max(space.md, insets.left + space.sm, insets.right + space.sm);

  return (
    <View
      accessibilityRole="tablist"
      testID="floating-navigation"
      style={[styles.bar, { marginHorizontal, marginBottom: insets.bottom + space.sm }]}
    >
      {TEST_BUILD ? (
        // Device-test builds only: an invisible line a row above the bar. maestro/subflows/scroll-to.yaml
        // moves what it taps above it, so the tap lands on the item, not the bar.
        <View testID="above-floating-navigation" pointerEvents="none" style={styles.clearance} />
      ) : null}
      {destinations.map(({ name, label, href, icon }) => {
        const selected = activeTab === name;
        const isSync = name === 'sync';
        const color = selected ? colors.primary : colors.textMuted;

        return (
          <Pressable
            key={href}
            accessibilityRole={Platform.OS === 'ios' ? 'button' : 'tab'}
            accessibilityState={{ selected }}
            accessibilityLabel={isSync ? `Sync, ${description}` : label}
            accessibilityShowsLargeContentViewer
            accessibilityLargeContentTitle={label}
            onPress={() => router.navigate(href as Href)}
            style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
          >
            <View style={styles.tabContent}>
              <View style={styles.icon}>
                {selected ? <View pointerEvents="none" style={styles.selectedIcon} /> : null}
                <Icon name={icon} size={24} color={color} />
                {isSync ? (
                  <View style={[styles.badge, { backgroundColor: statusTone.bg }]}>
                    <Text variant="caption" weight="600" color={statusTone.fg} style={styles.count}>{view.badgeCount}</Text>
                  </View>
                ) : null}
              </View>
              <Text
                variant="caption"
                weight={selected ? '600' : '500'}
                color={isSync && !selected ? statusTone.fg : color}
                center
                numberOfLines={fontScale > 1.2 ? 2 : 1}
                accessibilityLiveRegion={isSync ? 'polite' : undefined}
                style={styles.label}
              >
                {isSync ? view.compactLabel : label}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  clearance: { position: 'absolute', left: 0, right: 0, top: -MIN_TOUCH, height: 1 },
  bar: {
    ...elevation.card,
    flexDirection: 'row',
    maxWidth: '100%',
    backgroundColor: colors.surface,
    borderColor: colors.borderLight,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: space.xxs,
  },
  tab: {
    flex: 1,
    minHeight: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xxs,
    borderRadius: radius.pill,
  },
  tabContent: {
    alignItems: 'center',
    width: '100%',
    gap: space.xxs,
    paddingVertical: space.xxs,
  },
  pressed: { backgroundColor: colors.primaryLight },
  icon: {
    width: 52,
    maxWidth: '100%',
    height: iconFrameHeight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedIcon: {
    ...StyleSheet.absoluteFill,
    borderRadius: iconFrameHeight / 2,
    overflow: 'hidden',
    backgroundColor: `${colors.primary}1A`,
  },
  badge: {
    position: 'absolute',
    end: space.xs,
    top: 0,
    minWidth: 18,
    borderRadius: radius.pill,
    alignItems: 'center',
    paddingHorizontal: space.xs,
    paddingVertical: space.xxs,
  },
  count: { fontSize: 10, lineHeight: 12 },
  label: { fontSize: 12, lineHeight: 16 },
}));
