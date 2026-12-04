import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { radius, space, type } from '../theme';
import { useToneColors, type Tone } from './Badge';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

const icons: Record<Tone, IconName> = {
  neutral: 'information-outline',
  info: 'information-outline',
  success: 'check-circle-outline',
  warning: 'alert-outline',
  error: 'alert-circle-outline',
};

const iconSize = 20;
const minIconHeight = 26;

/** An inline message. Errors and warnings are announced to screen readers. */
export function Banner({ tone = 'info', title, children, action, icon }: { tone?: Tone; title?: string; children?: ReactNode; action?: ReactNode; icon?: IconName }) {
  const { fontScale } = useWindowDimensions();
  const t = useToneColors()[tone];
  const lineHeight = type.small.lineHeight * Math.min(fontScale, 2);
  const iconHeight = Math.max(minIconHeight, lineHeight);
  return (
    <View
      accessibilityRole={tone === 'error' || tone === 'warning' ? 'alert' : undefined}
      accessibilityLiveRegion={tone === 'error' ? 'assertive' : 'polite'}
      style={[styles.banner, { backgroundColor: t.bg, borderColor: t.soft, borderLeftColor: t.border }]}
    >
      <View style={[styles.icon, { height: iconHeight }]}>
        <Icon name={icon ?? icons[tone]} color={t.fg} size={iconSize} style={styles.iconGlyph} />
      </View>
      <View style={[styles.body, { paddingTop: (iconHeight - lineHeight) / 2 }]}>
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
    borderLeftWidth: 3,
    borderRadius: radius.lg,
  },
  icon: { width: iconSize, alignItems: 'center', justifyContent: 'center' },
  iconGlyph: { includeFontPadding: false },
  body: { flex: 1, minWidth: 0, gap: space.xs },
});
