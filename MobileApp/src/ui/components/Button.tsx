import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { colors, MIN_TOUCH, radius, space } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type ButtonKind = 'primary' | 'secondary' | 'danger' | 'danger-outline' | 'quiet' | 'on-brand';

export type ButtonProps = Omit<PressableProps, 'style' | 'children'> & {
  label: string;
  kind?: ButtonKind;
  busy?: boolean;
  block?: boolean;
  style?: StyleProp<ViewStyle>;
  hint?: string;
} & ({ iconOnly: true; icon: IconName } | { iconOnly?: false; icon?: IconName });

/**
 * Primary actions are filled. Secondary actions use an outline. Use on-brand on a dark navy surface.
 */
const palette: Record<ButtonKind, { bg: string; fg: string; border: string; pressed: string; pressedBorder: string }> = {
  primary: { bg: colors.primary, fg: colors.white, border: colors.primary, pressed: colors.primaryDark, pressedBorder: colors.primaryDark },
  secondary: { bg: colors.surface, fg: colors.primary, border: colors.border, pressed: colors.primaryLight, pressedBorder: colors.primary },
  danger: { bg: colors.error, fg: colors.white, border: colors.error, pressed: colors.errorDark, pressedBorder: colors.errorDark },
  'danger-outline': { bg: colors.surface, fg: colors.error, border: colors.error, pressed: colors.errorLight, pressedBorder: colors.errorDark },
  quiet: { bg: 'transparent', fg: colors.primary, border: 'transparent', pressed: colors.primaryLight, pressedBorder: colors.primaryLight },
  'on-brand': { bg: colors.primaryDark, fg: colors.white, border: colors.onBrandBorder, pressed: colors.primary, pressedBorder: colors.onBrandMuted },
};

export function Button({ label, kind = 'primary', icon, iconOnly, busy, block, disabled, style, hint, ...rest }: ButtonProps) {
  const p = palette[kind];
  const off = disabled || busy;
  const leading = busy ? <ActivityIndicator size="small" color={p.fg} /> : icon ? <Icon name={icon} color={p.fg} size={iconOnly ? 24 : 20} /> : null;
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
        { backgroundColor: pressed ? p.pressed : p.bg, borderColor: pressed ? p.pressedBorder : p.border, opacity: off ? 0.55 : 1 },
        block ? styles.block : null,
        iconOnly ? styles.iconOnly : null,
        style,
      ]}
      {...rest}
    >
      {iconOnly ? leading : (
        <View style={styles.row}>
          {leading ? <View style={styles.leading}>{leading}</View> : null}
          <Text variant="label" color={p.fg} center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.label}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: MIN_TOUCH,
    maxWidth: '100%',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  block: { alignSelf: 'stretch' },
  iconOnly: { minWidth: MIN_TOUCH, paddingHorizontal: 0 },
  row: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  leading: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1 },
});
