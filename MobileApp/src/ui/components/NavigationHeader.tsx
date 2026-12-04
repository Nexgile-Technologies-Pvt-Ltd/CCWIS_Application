import type { ReactNode } from 'react';
import { I18nManager, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, MIN_TOUCH, radius, space } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

/** The sync bar above the navigators already covers the top safe area. */
export function NavigationHeader({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <SafeAreaView edges={['left', 'right']} style={styles.surface}>
      <View style={[styles.row, !onBack && styles.withoutBack]}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={onBack}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
          >
            <Icon name={I18nManager.isRTL ? 'arrow-right' : 'arrow-left'} color={colors.primary} size={24} />
          </Pressable>
        ) : null}
        <Text variant="heading" accessibilityRole="header" numberOfLines={2} style={styles.title}>
          {title}
        </Text>
        {right}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  surface: { backgroundColor: colors.surface, borderBottomColor: colors.divider, borderBottomWidth: 1 },
  row: {
    minHeight: MIN_TOUCH + space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingStart: space.sm,
    paddingEnd: space.lg,
    paddingVertical: space.xs,
  },
  withoutBack: { paddingStart: space.lg },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: colors.surfaceMuted },
  pressed: { backgroundColor: colors.primaryLight },
  title: { flex: 1 },
});
