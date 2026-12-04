/**
 * Design tokens: the single source of truth for colour, type, spacing, radii and elevation.
 *
 * Colours are a navy and cool-slate palette. Every text and background pair the app draws meets
 * WCAG 2.2 AA (4.5:1 for text, 3:1 for large text and for controls such as input outlines); the
 * measured ratios are noted next to each token. Colour is never the only signal: a badge, banner
 * or row also says its state in words. Touch targets are at least 48 dp (WCAG 2.5.8 and Android
 * guidance; iOS asks 44 pt).
 */
export const colors = {
  // Brand
  primary: '#123f80', // navy: buttons, links, active tab. White on it 10.25:1; on the page 9.30:1
  primaryDark: '#0c2f63', // pressed primary. White on it 13.11:1
  primaryDeep: '#0a1f44', // brand mark. White on it 16.25:1
  primaryLight: '#e8eef8', // selected and pressed tint. Text on it 14.99:1, muted 6.47:1, navy 8.80:1

  // Neutrals (cool slate)
  ink: '#0f1a2a',
  text: '#0f1a2a', // 17.48:1 on surface, 15.86:1 on the page
  textMuted: '#4a5567', // 7.54:1 on surface, 6.84:1 on the page, at least 6.47:1 on every tint
  border: '#7a8496', // input and control outlines: 3.77:1 on surface, 3.42:1 on the page (WCAG 1.4.11)
  borderLight: '#dce2ea', // card and group hairlines (decorative)
  divider: '#e4e8ee', // separators between rows (decorative)
  surface: '#ffffff',
  surfaceMuted: '#f7f9fb', // recessed areas inside a card
  background: '#f2f4f7', // the page
  neutralLight: '#e9edf2', // neutral badge. Text on it 14.87:1

  // Status. Each has a colour for icons and edges, a darker shade for text and a tinted background.
  success: '#1a7f50', // icons and edges: 5.01:1 on surface
  successDark: '#0e6b40', // text: 6.57:1 on surface, 5.79:1 on successLight
  successLight: '#e6f4ec',
  successBorder: '#b5dcc6',
  warning: '#b57400', // icons and edges, never text: 3.84:1 on surface, 3.49:1 on warningLight
  warningDark: '#7a4a00', // text: 7.48:1 on surface, 6.79:1 on warningLight
  warningLight: '#fdf3df',
  warningBorder: '#f0d49a',
  error: '#b42318', // text and fills: 6.57:1 on surface, 5.75:1 on errorLight; white on it 6.57:1
  errorDark: '#8f1c13', // pressed danger. White on it 8.96:1
  errorLight: '#fdecea',
  errorBorder: '#f3c3bd',
  info: '#2f6fbd', // icons and edges: 5.09:1 on surface
  infoLight: '#e8f0fa', // navy text (primaryDark) on it 11.41:1
  infoBorder: '#bdd3ef',
  focus: '#2563eb', // 5.17:1 on surface
  white: '#ffffff',
  shadow: '#0f1a2a',
} as const;

/** A 4-point grid. */
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radius = { sm: 6, md: 8, lg: 12, xl: 16, pill: 999 } as const;
export const MIN_TOUCH = 48;

/**
 * Shadows: a soft lift for cards and groups, a stronger one for raised controls. iOS draws the
 * shadow props; Android draws `elevation`.
 */
export const elevation = {
  card: { shadowColor: colors.shadow, shadowOpacity: 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  raised: { shadowColor: colors.shadow, shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
} as const;

/**
 * IBM Plex Sans, embedded at build time by the expo-font config plugin (app.json). Each weight is
 * its own family named after the face's PostScript name, the same on Android and iOS, so every
 * weight renders as the real face on both platforms (also on Android 7 and 8, which cannot pick a
 * weight from a family). Always set the family and the weight together through `font()`.
 */
export const FONT_FACES = {
  '400': 'IBMPlexSans-Regular',
  '500': 'IBMPlexSans-Medium',
  '600': 'IBMPlexSans-SemiBold',
  '700': 'IBMPlexSans-Bold',
} as const;
export type FontWeight = keyof typeof FONT_FACES;

export function font(weight: FontWeight): { fontFamily: string; fontWeight: FontWeight } {
  return { fontFamily: FONT_FACES[weight], fontWeight: weight };
}

/**
 * The type scale, tuned for Plex (its line box is 1.3 em, so no line height is below that).
 * Plex digits are all the same width, so counts and times line up without tabular figures.
 */
export const type = {
  title: { ...font('600'), fontSize: 26, lineHeight: 34, letterSpacing: -0.3 },
  heading: { ...font('600'), fontSize: 20, lineHeight: 28, letterSpacing: -0.2 },
  subheading: { ...font('600'), fontSize: 17, lineHeight: 24, letterSpacing: -0.1 },
  body: { ...font('400'), fontSize: 16, lineHeight: 24, letterSpacing: 0 },
  label: { ...font('600'), fontSize: 15, lineHeight: 20, letterSpacing: 0 },
  small: { ...font('400'), fontSize: 14, lineHeight: 20, letterSpacing: 0 },
  caption: { ...font('400'), fontSize: 13, lineHeight: 18, letterSpacing: 0.1 },
  /** A figure in a summary tile. */
  metric: { ...font('600'), fontSize: 28, lineHeight: 36, letterSpacing: -0.4 },
};

/** Breakpoints: phones in one column; tablets (≥ 768 dp wide) show list and detail side by side. */
export const BREAKPOINT_TABLET = 768;
export const MAX_READABLE_WIDTH = 720;

export interface Layout {
  width: number;
  height: number;
  isTablet: boolean;
  isLandscape: boolean;
  /** Horizontal padding that grows on wide screens so lines stay readable. */
  gutter: number;
  /** Split view: list and detail side by side. */
  split: boolean;
}

export function layoutFor(width: number, height: number): Layout {
  const isTablet = Math.min(width, height) >= 600 || width >= BREAKPOINT_TABLET;
  return {
    width,
    height,
    isTablet,
    isLandscape: width > height,
    gutter: width >= 1000 ? space.xxl : width >= BREAKPOINT_TABLET ? space.xl : space.lg,
    split: width >= BREAKPOINT_TABLET,
  };
}
