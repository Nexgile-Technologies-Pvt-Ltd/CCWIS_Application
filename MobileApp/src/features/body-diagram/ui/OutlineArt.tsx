import { memo } from 'react';
import Svg, { Path, Text as SvgText } from 'react-native-svg';
import { FONT_FACES, useColors } from '@/ui';
import type { Outline } from '../outlines';

/**
 * The outline drawing (MOB-BODY-01, -02): the same shapes the PDF draws (pdf.ts outlineSvg), scaled
 * to the box. Decorative for screen readers: the canvas labels it and every mark is listed as text.
 */
export const OutlineArt = memo(function OutlineArt({ outline, width, height }: { outline: Outline; width: number; height: number }) {
  const colors = useColors();
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${outline.width} ${outline.height}`} accessible={false} importantForAccessibility="no-hide-descendants">
      {outline.shapes.map((s, i) =>
        s.kind === 'body' ? (
          <Path key={i} d={s.d} fill={colors.surface} stroke={colors.text} strokeWidth={1.2} />
        ) : s.kind === 'zone' ? (
          <Path key={i} d={s.d} fill="none" stroke={colors.textMuted} strokeWidth={0.8} strokeDasharray="3 2" />
        ) : (
          <Path key={i} d={s.d} fill="none" stroke={colors.border} strokeWidth={0.8} />
        ),
      )}
      {outline.labels.map((l, i) => (
        <SvgText key={`l${i}`} x={l.x} y={l.y} fontSize={l.size} fontFamily={FONT_FACES['400']} textAnchor="middle" fill={colors.textMuted}>
          {l.text}
        </SvgText>
      ))}
    </Svg>
  );
});
