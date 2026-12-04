import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { radius, space, themed, type Palette } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

/**
 * Per tone: `bg` tint, `fg` text and icon colour (at least 5.7:1 on its tint in both appearances,
 * palette.test.tsx), `border` the strong edge colour (banner and card accents) and `soft` a light
 * outline that matches the tint.
 */
export function toneColours(colors: Palette): Record<Tone, { bg: string; fg: string; border: string; soft: string }> {
  return {
    neutral: { bg: colors.neutralLight, fg: colors.text, border: colors.border, soft: colors.borderLight },
    info: { bg: colors.infoLight, fg: colors.primaryDark, border: colors.info, soft: colors.infoBorder },
    success: { bg: colors.successLight, fg: colors.successDark, border: colors.success, soft: colors.successBorder },
    warning: { bg: colors.warningLight, fg: colors.warningDark, border: colors.warning, soft: colors.warningBorder },
    error: { bg: colors.errorLight, fg: colors.error, border: colors.error, soft: colors.errorBorder },
  };
}
export const useToneColors = themed(toneColours);

/** A status label. Colour is never the only signal: the text says the state. */
export function Badge({ label, tone = 'neutral', icon, style }: { label: string; tone?: Tone; icon?: IconName; style?: StyleProp<ViewStyle> }) {
  const t = useToneColors()[tone];
  return (
    <View style={[styles.badge, { backgroundColor: t.bg, borderColor: t.soft }, style]}>
      {icon ? <Icon name={icon} size={14} color={t.fg} /> : null}
      <Text variant="caption" color={t.fg} weight="600" style={styles.label}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    alignSelf: 'flex-start',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: space.xxs,
    maxWidth: '100%',
  },
  label: { flexShrink: 1 },
});
