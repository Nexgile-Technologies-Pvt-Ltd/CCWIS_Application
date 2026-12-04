import { DarkTheme, DefaultTheme, type Theme } from 'expo-router';
import { font, palettes, type Palette, type SchemeName } from './tokens';

function navigationThemeFor(base: Theme, colors: Palette): Theme {
  return {
    ...base,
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
}

/**
 * The navigator and its tab bar use the app's colours and IBM Plex Sans, light or dark with the
 * phone. The Sync attention badge is `onError` on the error colour (palette.test.tsx).
 */
export const navigationThemes: Readonly<Record<SchemeName, Theme>> = {
  light: navigationThemeFor(DefaultTheme, palettes.light),
  dark: navigationThemeFor(DarkTheme, palettes.dark),
};
