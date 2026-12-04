import { Text as RNText, type TextProps } from 'react-native';
import { font, type, useColors, type FontWeight } from '../theme';

type Variant = keyof typeof type;

export interface AppTextProps extends TextProps {
  variant?: Variant;
  color?: string;
  muted?: boolean;
  /** One of the embedded IBM Plex Sans weights; sets the matching face, not a synthesized bold. */
  weight?: FontWeight;
  center?: boolean;
}

/** Text that follows the system font size (dynamic type); headings are marked for screen readers. */
export function Text({ variant = 'body', color, muted, weight, center, style, ...rest }: AppTextProps) {
  const colors = useColors();
  const isHeading = variant === 'title' || variant === 'heading' || variant === 'subheading';
  return (
    <RNText
      accessibilityRole={isHeading ? 'header' : rest.accessibilityRole}
      maxFontSizeMultiplier={2}
      style={[
        type[variant],
        weight ? font(weight) : null,
        // Android pads custom fonts for tall glyphs, which sets them low in buttons and badges.
        { color: color ?? (muted ? colors.textMuted : colors.text), includeFontPadding: false },
        center ? { textAlign: 'center' } : null,
        style,
      ]}
      {...rest}
    />
  );
}
