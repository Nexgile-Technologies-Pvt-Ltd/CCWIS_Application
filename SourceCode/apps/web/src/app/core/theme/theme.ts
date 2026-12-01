import { THEMES, type Theme } from '@ccwis/design';

export const DEFAULT_THEME_ID = 'blue';

/** Resolves a stored or requested theme id to a known theme, falling back to the default. */
export function resolveTheme(requested: string | null | undefined): Theme {
  const theme = THEMES.find((t) => t.id === requested) ?? THEMES.find((t) => t.id === DEFAULT_THEME_ID);
  if (!theme) throw new Error('Design package ships no default theme');
  return theme;
}
