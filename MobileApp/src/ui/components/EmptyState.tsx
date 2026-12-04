import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export function EmptyState({
  icon = 'inbox-outline',
  title,
  children,
  compact = false,
}: {
  icon?: IconName;
  title: string;
  children?: ReactNode;
  compact?: boolean;
}) {
  return (
    <View style={[styles.wrap, compact && styles.compact]}>
      <View style={[styles.badge, compact && styles.smallBadge]}>
        <Icon name={icon} size={compact ? 20 : 24} color={colors.primary} />
      </View>
      <View style={[styles.body, compact && styles.compactBody]}>
        <Text variant={compact ? 'label' : 'subheading'} center={!compact}>
          {title}
        </Text>
        {typeof children === 'string' ? (
          <Text variant="small" muted center={!compact}>{children}</Text>
        ) : (
          children
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: space.md,
    padding: space.xl,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  compact: { flexDirection: 'row', padding: space.md },
  badge: { width: 48, height: 48, borderRadius: radius.lg, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  smallBadge: { width: 36, height: 36, borderRadius: radius.md },
  body: { gap: space.xs, maxWidth: 420 },
  compactBody: { flex: 1, maxWidth: undefined },
});
