import { StyleSheet, useColorScheme, useWindowDimensions } from 'react-native';
import { useAppearancePreference } from './appearance';
import { darkColors, layoutFor, lightColors, palettes, type Layout, type Palette, type SchemeName } from './tokens';

export * from './tokens';

export function useLayout(): Layout {
  const { width, height } = useWindowDimensions();
  return layoutFor(width, height);
}

/**
 * The appearance the app draws in: the worker's Theme choice in More when it is Light or Dark, else
 * the phone's own setting. Both re-render the caller when they change, also while the app is open
 * (useColorScheme subscribes to the Appearance module), so every screen built from these hooks
 * switches at once. Anything other than "dark" is light.
 */
export function useScheme(): SchemeName {
  const chosen = useAppearancePreference();
  const phone = useColorScheme();
  if (chosen !== 'system') return chosen;
  return phone === 'dark' ? 'dark' : 'light';
}

/** The colours for the phone's current appearance. */
export function useColors(): Palette {
  return palettes[useScheme()];
}

/**
 * A value built from a palette, once per appearance when the module loads, read for the current one:
 * `const useButtonColours = themed((c) => ({ ... }))`, then `useButtonColours()` in the component.
 */
export function themed<T>(build: (colors: Palette) => T): () => T {
  const built: Readonly<Record<SchemeName, T>> = { light: build(lightColors), dark: build(darkColors) };
  return function useThemed() {
    return built[useScheme()];
  };
}

type NamedStyles = Parameters<typeof StyleSheet.create>[0];

/**
 * A style sheet that follows the appearance: `const useStyles = makeStyles((colors) => ({ ... }))` at
 * module level, then `const styles = useStyles()` at the top of the component.
 */
export function makeStyles<S extends NamedStyles>(build: (colors: Palette) => S & NamedStyles): () => Readonly<S> {
  return themed((colors) => StyleSheet.create(build(colors)));
}
