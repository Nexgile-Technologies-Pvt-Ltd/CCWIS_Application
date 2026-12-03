import { useWindowDimensions } from 'react-native';

/**
 * Design tokens. Colours are U.S. Web Design System (USWDS) system tokens, which meet WCAG 2.2 AA
 * contrast for text on white and white on the dark tokens (Section 508, Exhibit D TA648).
 * Touch targets are at least 48 dp (WCAG 2.5.8 and Android guidance; iOS asks 44 pt).
 */
export const colors = {
  primary: '#1a4480', // blue-60v
  primaryDark: '#162e51', // blue-80v
  primaryLight: '#d9e8f6', // blue-10
  ink: '#1b1b1b', // gray-90
  text: '#1b1b1b',
  textMuted: '#565c65', // gray-cool-60 (7:1 on white)
  border: '#a9aeb1', // gray-cool-30
  borderLight: '#dfe1e2', // gray-cool-10
  surface: '#ffffff',
  background: '#f0f0f0', // gray-5
  success: '#00a91c', // green-cool-50v (icons, borders)
  successDark: '#008817', // text on light
  successLight: '#ecf3ec',
  warning: '#ffbe2e', // gold-20v (borders, never text)
  warningLight: '#faf3d1',
  error: '#b50909', // red-60v
  errorLight: '#f4e3db',
  info: '#00bde3', // cyan-30v
  infoLight: '#e7f6f8',
  focus: '#2491ff', // blue-40v
  white: '#ffffff',
} as const;

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 4, md: 8, lg: 12, pill: 999 } as const;
export const MIN_TOUCH = 48;

export const type = {
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700' as const },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '700' as const },
  subheading: { fontSize: 17, lineHeight: 22, fontWeight: '600' as const },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' as const },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '600' as const },
  small: { fontSize: 14, lineHeight: 19, fontWeight: '400' as const },
  caption: { fontSize: 13, lineHeight: 17, fontWeight: '400' as const },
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

export function useLayout(): Layout {
  const { width, height } = useWindowDimensions();
  return layoutFor(width, height);
}
