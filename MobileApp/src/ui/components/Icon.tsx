import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';
import { colors } from '../theme';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Decorative by default: the label next to it is what a screen reader reads. */
export function Icon({ name, size = 22, color = colors.text, style }: { name: IconName; size?: number; color?: string; style?: ComponentProps<typeof MaterialCommunityIcons>['style'] }) {
  return <MaterialCommunityIcons name={name} size={size} color={color} style={style} accessible={false} importantForAccessibility="no" />;
}
