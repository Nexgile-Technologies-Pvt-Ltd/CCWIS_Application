import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

const tones: Record<Tone, { bg: string; fg: string; border: string }> = {
  neutral: { bg: colors.background, fg: colors.text, border: colors.border },
  info: { bg: colors.infoLight, fg: colors.primaryDark, border: colors.info },
  success: { bg: colors.successLight, fg: colors.successDark, border: colors.success },
  warning: { bg: colors.warningLight, fg: colors.ink, border: colors.warning },
  error: { bg: colors.errorLight, fg: colors.error, border: colors.error },
};

/** A status label. Colour is never the only signal: the text says the state. */
export function Badge({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const t = tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: t.bg, borderColor: t.border }]}>
      {icon ? <Icon name={icon} size={14} color={t.fg} /> : null}
      <Text variant="caption" color={t.fg} weight="600">
        {label}
      </Text>
    </View>
  );
}

export function toneColors(tone: Tone) {
  return tones[tone];
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xxs,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: space.xxs,
  },
});
