import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { radius, space } from '../theme';
import { toneColors, type Tone } from './Badge';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

const icons: Record<Tone, IconName> = {
  neutral: 'information-outline',
  info: 'information-outline',
  success: 'check-circle-outline',
  warning: 'alert-outline',
  error: 'alert-circle-outline',
};

/** An inline message. Errors and warnings are announced to screen readers. */
export function Banner({ tone = 'info', title, children, action }: { tone?: Tone; title?: string; children?: ReactNode; action?: ReactNode }) {
  const t = toneColors(tone);
  return (
    <View
      accessibilityRole={tone === 'error' || tone === 'warning' ? 'alert' : undefined}
      accessibilityLiveRegion={tone === 'error' ? 'assertive' : 'polite'}
      style={[styles.banner, { backgroundColor: t.bg, borderColor: t.soft, borderLeftColor: t.border }]}
    >
      <Icon name={icons[tone]} color={t.fg} size={22} />
      <View style={styles.body}>
        {title ? <Text variant="label">{title}</Text> : null}
        {typeof children === 'string' ? <Text variant="small">{children}</Text> : children}
        {action}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: radius.md,
  },
  body: { flex: 1, gap: space.xs },
});
