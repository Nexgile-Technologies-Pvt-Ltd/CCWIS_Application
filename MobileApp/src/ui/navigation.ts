import { DefaultTheme, type Theme } from 'expo-router';
import { colors, font } from './tokens';

/**
 * React Navigation's theme: the stack headers, the tab bar, its labels and its badge take the
 * app's colours and IBM Plex Sans. The tab badge (the Sync attention count) is white on the error
 * colour, 6.57:1.
 */
export const navigationTheme: Theme = {
  ...DefaultTheme,
  colors: {
    primary: colors.primary,
    background: colors.background,
    card: colors.surface,
    text: colors.text,
    border: colors.divider,
    notification: colors.error,
  },
  fonts: { regular: font('400'), medium: font('500'), bold: font('600'), heavy: font('700') },
};

/**
 * Header title text, also set on each navigator: on iOS 26 (Liquid Glass) the native stack
 * leaves the theme fonts out and only applies the ones in the screen options.
 */
export const headerTitleStyle = { ...font('600'), color: colors.text };
