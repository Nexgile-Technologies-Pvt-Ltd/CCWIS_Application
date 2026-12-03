import { Text as RNText, type TextProps, type TextStyle } from 'react-native';
import { colors, type } from '../theme';

type Variant = keyof typeof type;

export interface AppTextProps extends TextProps {
  variant?: Variant;
  color?: string;
  muted?: boolean;
  weight?: TextStyle['fontWeight'];
  center?: boolean;
}

/** Text that follows the system font size (dynamic type); headings are marked for screen readers. */
export function Text({ variant = 'body', color, muted, weight, center, style, ...rest }: AppTextProps) {
  const isHeading = variant === 'title' || variant === 'heading' || variant === 'subheading';
  return (
    <RNText
      accessibilityRole={isHeading ? 'header' : rest.accessibilityRole}
      maxFontSizeMultiplier={2}
      style={[
        type[variant],
        { color: color ?? (muted ? colors.textMuted : colors.text) },
        weight ? { fontWeight: weight } : null,
        center ? { textAlign: 'center' } : null,
        style,
      ]}
      {...rest}
    />
  );
}
