import { DefaultTheme, type Theme } from 'expo-router';
import { colors, font } from './tokens';

/**
 * The navigator and its tab bar use the app's colours and IBM Plex Sans. The Sync attention badge
 * is white on the error colour, 6.57:1.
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
