/**
 * Design tokens: the single source of truth for colour, type, spacing, radii and elevation.
 *
 * Navy and cool-slate surfaces with separate colours for text, controls and decorative borders.
 * Status indicators also carry a text label. The shared control target is 48 dp.
 *
 * The app follows the phone's appearance, light or dark, and switches while it is open. Each colour
 * is a role with a light and a dark value; screens read the current one with `useColors()` or
 * `makeStyles()` (theme.ts), never a fixed palette. The contrast of every pairing the screens use is
 * checked for both palettes in palette.test.tsx (WCAG 2.2: 4.5:1 for text, 3:1 for icons and edges).
 */
export interface Palette {
  // Brand
  /** Links, icons, the active tab and selected states; also a fill under `onPrimary`. */
  readonly primary: string;
  /** A pressed `primary` fill. */
  readonly primaryPressed: string;
  /** Text and icons on `primary` and `primaryPressed` fills. */
  readonly onPrimary: string;
  /** Strong brand text and icons (status text on the info tint, figures' icons). */
  readonly primaryDark: string;
  /** The strongest brand text: figures and their headings. */
  readonly primaryDeep: string;
  /** The selected and pressed tint. */
  readonly primaryLight: string;
  /** The brand surface (My Day's heading, the app mark). */
  readonly brand: string;
  /** A control raised on the brand surface, and pressed. */
  readonly brandRaised: string;
  readonly brandPressed: string;
  /** Text on the brand surface, muted text on it, and control edges on it. */
  readonly onBrand: string;
  readonly onBrandMuted: string;
  readonly onBrandBorder: string;

  // Neutrals (cool slate)
  readonly text: string;
  readonly textMuted: string;
  /** Input and control outlines (WCAG 1.4.11: at least 3:1). */
  readonly border: string;
  /** Card and group outlines (decorative). */
  readonly borderLight: string;
  /** Separators between rows (decorative). */
  readonly divider: string;
  readonly surface: string;
  /** Recessed areas inside a card. */
  readonly surfaceMuted: string;
  /** The page. */
  readonly background: string;
  readonly neutralLight: string;
  /** A surface that stands out against the page (the Offline bar, a selected mark), and text on it. */
  readonly inverse: string;
  readonly onInverse: string;
  /** The PIN and unlock screens: their page, and the edge of a PIN key. */
  readonly lockBackground: string;
  readonly keyBorder: string;

  // Status. Each has a colour for icons and edges, a stronger shade for text and a tinted background.
  readonly success: string;
  readonly successDark: string;
  readonly successLight: string;
  readonly successBorder: string;
  /** Icons and edges, never text. */
  readonly warning: string;
  readonly warningDark: string;
  readonly warningLight: string;
  readonly warningBorder: string;
  /** Error text and icons; also the danger fill under `onError`. */
  readonly error: string;
  /** A pressed danger fill. */
  readonly errorPressed: string;
  /** Text and icons on `error` and `errorPressed` fills. */
  readonly onError: string;
  /** Strong error text. */
  readonly errorDark: string;
  readonly errorLight: string;
  readonly errorBorder: string;
  readonly info: string;
  readonly infoLight: string;
  readonly infoBorder: string;
  readonly focus: string;
}

/** The light palette. Ratios are against the named background. */
export const lightColors: Palette = {
  primary: '#123f80', // navy: buttons, links, active tab. White on it 10.25:1; on the page 9.30:1
  primaryPressed: '#0c2f63', // white on it 13.11:1
  onPrimary: '#ffffff',
  primaryDark: '#0c2f63', // 11.41:1 on infoLight
  primaryDeep: '#0a1f44',
  primaryLight: '#e8eef8', // selected and pressed tint. Text on it 14.99:1, muted 6.47:1, navy 8.80:1
  brand: '#0a1f44', // white on it 16.25:1
  brandRaised: '#0c2f63',
  brandPressed: '#123f80',
  onBrand: '#ffffff',
  onBrandMuted: '#d7e5f8',
  onBrandBorder: '#6b87ae',

  text: '#0f1a2a', // 17.48:1 on surface, 15.86:1 on the page
  textMuted: '#4a5567', // 7.54:1 on surface, 6.84:1 on the page, at least 6.47:1 on every tint
  border: '#7a8496', // 3.77:1 on surface, 3.42:1 on the page
  borderLight: '#dbe3ed',
  divider: '#e2e8f1',
  surface: '#ffffff',
  surfaceMuted: '#f5f8fc',
  background: '#f1f5fa',
  neutralLight: '#e9eef5',
  inverse: '#0f1a2a',
  onInverse: '#ffffff',
  lockBackground: '#f2f4f7',
  keyBorder: '#dce2ea',

  success: '#1a7f50', // 5.01:1 on surface
  successDark: '#0e6b40', // 6.57:1 on surface, 5.79:1 on successLight
  successLight: '#e6f4ec',
  successBorder: '#b5dcc6',
  warning: '#b57400', // 3.84:1 on surface, 3.49:1 on warningLight
  warningDark: '#7a4a00', // 7.48:1 on surface, 6.79:1 on warningLight
  warningLight: '#fdf3df',
  warningBorder: '#f0d49a',
  error: '#b42318', // 6.57:1 on surface, 5.75:1 on errorLight; white on it 6.57:1
  errorPressed: '#8f1c13', // white on it 8.96:1
  onError: '#ffffff',
  errorDark: '#8f1c13',
  errorLight: '#fdecea',
  errorBorder: '#f3c3bd',
  info: '#2f6fbd', // 5.09:1 on surface
  infoLight: '#e8f0fa',
  infoBorder: '#bdd3ef',
  focus: '#2563eb', // 5.17:1 on surface
};

/**
 * The dark palette: slate-navy surfaces, light text, and lighter brand and status colours so they
 * read on dark surfaces. Fills that carry text (`primary`, `error`) are light, so the text on them
 * (`onPrimary`, `onError`) is dark. The brand surface stays navy with white text.
 */
export const darkColors: Palette = {
  primary: '#8cb8ff', // 8.48:1 on surface, 9.29:1 on the page; onPrimary on it 8.06:1
  primaryPressed: '#b4d0ff',
  onPrimary: '#0a1f44',
  primaryDark: '#c8dcff', // 11.06:1 on infoLight
  primaryDeep: '#e1ecff',
  primaryLight: '#1b2c48', // text on it 11.99:1, muted 6.53:1, primary 6.94:1
  brand: '#16305a', // white on it 13.09:1
  brandRaised: '#1f3f70',
  brandPressed: '#2a4d85',
  onBrand: '#ffffff',
  onBrandMuted: '#d7e5f8',
  onBrandBorder: '#6b87ae',

  text: '#e8eef6', // 14.64:1 on surface, 16.04:1 on the page
  textMuted: '#a7b2c3', // 7.98:1 on surface, at least 6.53:1 on every tint
  border: '#6e7a8e',
  borderLight: '#2a3649',
  divider: '#243044',
  surface: '#131c2b',
  surfaceMuted: '#0f1725',
  background: '#0b1220',
  neutralLight: '#1f2a3b',
  inverse: '#e2e8f1',
  onInverse: '#0f1a2a',
  lockBackground: '#0b1220',
  keyBorder: '#2a3649',

  success: '#4cc38a',
  successDark: '#86e0b0',
  successLight: '#11291e',
  successBorder: '#245c40',
  warning: '#f0b13e',
  warningDark: '#f7cf7f',
  warningLight: '#2c220e',
  warningBorder: '#5e4716',
  error: '#ff8a7f', // 7.48:1 on surface, 7.41:1 on errorLight; onError on it 7.49:1
  errorPressed: '#ffb0a8',
  onError: '#3b0906',
  errorDark: '#ffb4ab',
  errorLight: '#33130f',
  errorBorder: '#6b2a23',
  info: '#6fa8f0',
  infoLight: '#142540',
  infoBorder: '#2c4a74',
  focus: '#8ab4ff',
};

export type SchemeName = 'light' | 'dark';
export const palettes: Readonly<Record<SchemeName, Palette>> = { light: lightColors, dark: darkColors };

/**
 * Colours that stay the same in both appearances: photos and video sit on black with white text
 * (the camera's own controls too), and a drawn signature is black ink on white paper, as it is saved.
 */
export const fixedColors = {
  black: '#000000',
  white: '#ffffff',
  /** The camera's control panel and photo review, and its prompt strip. */
  camera: '#0f1a2a',
  cameraPrompt: '#0c2f63',
  paper: '#ffffff',
  paperInk: '#0f1a2a',
  paperLine: '#7a8496',
} as const;

/** WCAG 2.2 relative luminance of a `#rrggbb` colour, from 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG 2.2 contrast ratio of two `#rrggbb` colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** A 4-point grid. */
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radius = { sm: 6, md: 10, lg: 14, xl: 18, pill: 999 } as const;
export const MIN_TOUCH = 48;

/**
 * Shadows: a soft lift for cards and groups, a stronger one for raised controls. iOS draws the
 * shadow props; Android draws `elevation`. The same in both appearances (on dark surfaces the
 * outlines, not the shadow, separate a card from the page).
 */
const SHADOW = '#0f1a2a';

export const elevation = {
  card: { shadowColor: SHADOW, shadowOpacity: 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  raised: { shadowColor: SHADOW, shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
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
  title: { ...font('600'), fontSize: 28, lineHeight: 37, letterSpacing: -0.55 },
  heading: { ...font('600'), fontSize: 21, lineHeight: 28, letterSpacing: -0.33 },
  subheading: { ...font('600'), fontSize: 17, lineHeight: 24, letterSpacing: -0.16 },
  body: { ...font('400'), fontSize: 16, lineHeight: 24, letterSpacing: 0 },
  label: { ...font('600'), fontSize: 15, lineHeight: 20, letterSpacing: 0 },
  small: { ...font('400'), fontSize: 14, lineHeight: 20, letterSpacing: 0 },
  caption: { ...font('400'), fontSize: 13, lineHeight: 18, letterSpacing: 0.1 },
  /** A figure in a summary tile. */
  metric: { ...font('600'), fontSize: 30, lineHeight: 39, letterSpacing: -0.55 },
};

/** Breakpoints: phones in one column; tablets (≥ 768 dp wide) show list and detail side by side. */
export const BREAKPOINT_TABLET = 768;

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
