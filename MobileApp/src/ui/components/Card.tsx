import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { elevation, makeStyles, radius, space, useColors } from '../theme';

export function Card({
  children,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  style,
  accent,
}: {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  /** A coloured left edge for urgency (overdue, attention). */
  accent?: string;
}) {
  const colors = useColors();
  const styles = useStyles();
  const body = [styles.card, accent ? { borderLeftColor: accent, borderLeftWidth: 4 } : null, style];
  if (!onPress) return <View style={body}>{children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [...body, pressed ? { backgroundColor: colors.primaryLight } : null]}
    >
      {children}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: space.lg,
    gap: space.sm,
    ...elevation.card,
  },
}));
