import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';
import { useColors } from '../theme';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Decorative by default: the label next to it is what a screen reader reads. */
export function Icon({ name, size = 22, color, style }: { name: IconName; size?: number; color?: string; style?: ComponentProps<typeof MaterialCommunityIcons>['style'] }) {
  const colors = useColors();
  return <MaterialCommunityIcons name={name} size={size} color={color ?? colors.text} style={style} accessible={false} importantForAccessibility="no" />;
}
