import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { elevation, makeStyles, MIN_TOUCH, radius, space, useColors } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** A row in a list with detail lines, a trailing element or a full-width footer. */
export function ListRow({
  title,
  detail,
  icon,
  trailing,
  footer,
  onPress,
  accessibilityLabel,
  last,
}: {
  title: string;
  detail?: string | (string | null | undefined)[];
  icon?: IconName;
  trailing?: ReactNode;
  footer?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  last?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  const lines = (Array.isArray(detail) ? detail : detail ? [detail] : []).filter((x): x is string => !!x);
  const content = (
    <View style={[styles.item, !last ? styles.divider : null]}>
      <View style={styles.row}>
        {icon ? (
          <View style={styles.iconTile}>
            <Icon name={icon} color={colors.primary} size={20} />
          </View>
        ) : null}
        <View style={styles.body}>
          <Text weight="600">{title}</Text>
          {lines.map((l, i) => (
            <Text key={i} variant="small" muted>
              {l}
            </Text>
          ))}
        </View>
        {trailing != null || onPress ? (
          <View style={styles.end}>
            {trailing != null ? <View style={styles.trailing}>{trailing}</View> : null}
            {onPress ? <Icon name="chevron-right" size={18} color={colors.textMuted} /> : null}
          </View>
        ) : null}
      </View>
      {footer}
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, ...lines].join(', ')}
      onPress={onPress}
      style={({ pressed }) => (pressed ? { backgroundColor: colors.primaryLight } : null)}
    >
      {content}
    </Pressable>
  );
}

/** A white group of rows. The outer view casts the shadow; the inner one clips rows to the corners. */
export function ListGroup({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.lift}>
      <View style={styles.group}>{children}</View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  lift: { borderRadius: radius.xl, backgroundColor: colors.surface, ...elevation.card },
  group: { backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.borderLight, overflow: 'hidden' },
  item: { minHeight: MIN_TOUCH + 8, justifyContent: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  iconTile: { width: 40, height: 40, borderRadius: radius.lg, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0, gap: space.xxs },
  end: { flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: '45%', flexShrink: 1 },
  trailing: { flexShrink: 1, alignItems: 'flex-end' },
}));
