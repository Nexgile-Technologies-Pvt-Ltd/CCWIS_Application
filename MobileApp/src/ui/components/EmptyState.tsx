import type { ReactNode } from 'react';
import { View } from 'react-native';
import { makeStyles, radius, space, useColors } from '../theme';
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
  const colors = useColors();
  const styles = useStyles();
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

const useStyles = makeStyles((colors) => ({
  wrap: {
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.xl,
    paddingVertical: space.xxl,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
  },
  compact: { flexDirection: 'row', paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: colors.surfaceMuted },
  badge: { width: 52, height: 52, borderRadius: radius.xl, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  smallBadge: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.neutralLight },
  body: { gap: space.sm, maxWidth: 360, width: '100%' },
  compactBody: { flex: 1, minWidth: 0, maxWidth: undefined, width: undefined },
}));
