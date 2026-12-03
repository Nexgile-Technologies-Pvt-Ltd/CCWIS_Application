import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { colors, MIN_TOUCH, radius, space } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type ButtonKind = 'primary' | 'secondary' | 'danger' | 'quiet';

export interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  label: string;
  kind?: ButtonKind;
  icon?: IconName;
  busy?: boolean;
  block?: boolean;
  style?: StyleProp<ViewStyle>;
  hint?: string;
}

const palette: Record<ButtonKind, { bg: string; fg: string; border: string; pressed: string }> = {
  primary: { bg: colors.primary, fg: colors.white, border: colors.primary, pressed: colors.primaryDark },
  secondary: { bg: colors.surface, fg: colors.primary, border: colors.primary, pressed: colors.primaryLight },
  danger: { bg: colors.error, fg: colors.white, border: colors.error, pressed: '#8b0a03' },
  quiet: { bg: 'transparent', fg: colors.primary, border: 'transparent', pressed: colors.primaryLight },
};

export function Button({ label, kind = 'primary', icon, busy, block, disabled, style, hint, ...rest }: ButtonProps) {
  const p = palette[kind];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      hitSlop={4}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: pressed ? p.pressed : p.bg, borderColor: p.border, opacity: off ? 0.55 : 1 },
        block ? styles.block : null,
        style,
      ]}
      {...rest}
    >
      <View style={styles.row}>
        {busy ? <ActivityIndicator color={p.fg} /> : icon ? <Icon name={icon} color={p.fg} size={20} /> : null}
        <Text variant="label" color={p.fg} numberOfLines={2} center>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  block: { alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
