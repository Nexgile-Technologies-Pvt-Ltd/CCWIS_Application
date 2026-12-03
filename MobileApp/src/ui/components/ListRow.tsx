import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, MIN_TOUCH, space } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** A row in a list: title, detail lines and an optional trailing element; at least 48 dp tall. */
export function ListRow({
  title,
  detail,
  icon,
  trailing,
  onPress,
  accessibilityLabel,
  last,
}: {
  title: string;
  detail?: string | (string | null | undefined)[];
  icon?: IconName;
  trailing?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  last?: boolean;
}) {
  const lines = (Array.isArray(detail) ? detail : detail ? [detail] : []).filter((x): x is string => !!x);
  const content = (
    <View style={[styles.row, !last ? styles.divider : null]}>
      {icon ? <Icon name={icon} color={colors.primary} /> : null}
      <View style={styles.body}>
        <Text variant="label">{title}</Text>
        {lines.map((l, i) => (
          <Text key={i} variant="small" muted>
            {l}
          </Text>
        ))}
      </View>
      {trailing}
      {onPress ? <Icon name="chevron-right" color={colors.textMuted} /> : null}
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

export function ListGroup({ children }: { children: ReactNode }) {
  return <View style={styles.group}>{children}</View>;
}

const styles = StyleSheet.create({
  group: { backgroundColor: colors.surface, borderRadius: 8, borderWidth: 1, borderColor: colors.borderLight, overflow: 'hidden' },
  row: { minHeight: MIN_TOUCH + 8, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  body: { flex: 1, gap: space.xxs },
});
