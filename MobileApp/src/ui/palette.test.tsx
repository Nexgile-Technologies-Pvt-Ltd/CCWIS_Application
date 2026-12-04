import { barColours, type BarLook } from '@/screens/shell/bar-view';
import { toneColours, type Tone } from './components/Badge';
import { buttonColours, type ButtonKind } from './components/Button';
import { contrastRatio, darkColors, fixedColors, lightColors, luminance, palettes, type Palette } from './tokens';

/**
 * WCAG 2.2 contrast for every pairing the screens use, in both appearances: 4.5:1 for text (1.4.3),
 * 3:1 for icons, control outlines and edges that carry meaning (1.4.11). Status text on its tint
 * keeps the design's stronger 5.7:1.
 */
const TEXT = 4.5;
const NON_TEXT = 3;
const STATUS_TEXT = 5.7;

type Role = keyof Palette;
// The PIN and unlock screens sit on lockBackground.
const pages: Role[] = ['surface', 'background', 'surfaceMuted', 'lockBackground'];
const tints: Role[] = ['primaryLight', 'neutralLight', 'infoLight', 'successLight', 'warningLight', 'errorLight'];

/** [foreground, background, minimum]: what the screens draw on what. */
const pairs: [Role, Role, number][] = [
  // Body text and muted text on every page colour and tint (banners, rows pressed, summary tiles).
  ...[...pages, ...tints].flatMap((bg): [Role, Role, number][] => [
    ['text', bg, 7],
    ['textMuted', bg, TEXT],
  ]),
  // Links, icons and the active tab; icon tiles on the selected tint.
  ...[...pages, 'primaryLight', 'neutralLight', 'infoLight'].map((bg): [Role, Role, number] => ['primary', bg as Role, TEXT]),
  // Strong brand text: the info badge, the Syncing bar, figures' icons and headings.
  ['primaryDark', 'infoLight', STATUS_TEXT],
  ['primaryDark', 'primaryLight', STATUS_TEXT],
  ['primaryDark', 'surface', 7],
  ['primaryDeep', 'surface', 7],
  ['primaryDeep', 'infoLight', 7],
  // Error text over inputs and in cards; strong error and warning text on their tints and on cards.
  ...pages.map((bg): [Role, Role, number] => ['error', bg, TEXT]),
  ['errorDark', 'errorLight', STATUS_TEXT],
  ['errorDark', 'surface', TEXT],
  ['warningDark', 'warningLight', STATUS_TEXT],
  ['warningDark', 'surface', TEXT],
  ['successDark', 'successLight', STATUS_TEXT],
  ['successDark', 'surface', TEXT],
  // Fills that carry text: buttons, the selected chip and tab, a body-diagram mark, the Sync badge.
  ['onPrimary', 'primary', TEXT],
  ['onPrimary', 'primaryPressed', TEXT],
  ['onError', 'error', TEXT],
  ['onError', 'errorPressed', TEXT],
  ['onInverse', 'inverse', TEXT],
  // The brand surface (My Day's heading, the app mark) and the controls on it.
  ['onBrand', 'brand', 7],
  ['onBrandMuted', 'brand', TEXT],
  ['onBrand', 'brandRaised', TEXT],
  ['onBrand', 'brandPressed', TEXT],
  ['onBrandBorder', 'brand', NON_TEXT],
  // Control outlines (inputs sit on surfaceMuted), the focus ring, status icons and card accents.
  ...pages.map((bg): [Role, Role, number] => ['border', bg, NON_TEXT]),
  ['focus', 'surface', NON_TEXT],
  ...(['success', 'warning', 'error', 'info', 'primary'] as Role[]).map((fg): [Role, Role, number] => [fg, 'surface', NON_TEXT]),
  ['warning', 'warningLight', NON_TEXT],
  ['info', 'infoLight', NON_TEXT],
  ['success', 'successLight', NON_TEXT],
  ['error', 'errorLight', NON_TEXT],
];

describe.each([
  ['light', lightColors],
  ['dark', darkColors],
] as const)('the %s palette', (_name, c) => {
  it.each(pairs)('%s on %s is at least %d:1', (fg, bg, min) => {
    expect(contrastRatio(c[fg], c[bg])).toBeGreaterThanOrEqual(min);
  });

  it('gives every button kind readable text, at rest and pressed', () => {
    const kinds = buttonColours(c);
    for (const kind of Object.keys(kinds) as ButtonKind[]) {
      const k = kinds[kind];
      // A quiet button has no fill: its text sits on the page or a card.
      const rests = k.bg === 'transparent' ? pages.map((r) => c[r]) : [k.bg];
      for (const bg of [...rests, k.pressed]) expect({ kind, ratio: contrastRatio(k.fg, bg) >= TEXT }).toEqual({ kind, ratio: true });
    }
  });

  it('gives every badge and banner tone status text at 5.7:1 and an edge at 3:1 on its tint', () => {
    const tones = toneColours(c);
    for (const tone of Object.keys(tones) as Tone[]) {
      expect({ tone, text: contrastRatio(tones[tone].fg, tones[tone].bg) >= STATUS_TEXT }).toEqual({ tone, text: true });
      expect({ tone, edge: contrastRatio(tones[tone].border, tones[tone].bg) >= NON_TEXT }).toEqual({ tone, edge: true });
    }
  });

  it('keeps the sync status bar readable in every state', () => {
    const looks: BarLook[] = ['sign-in', 'update', 'revoked', 'attention', 'syncing', 'offline', 'online', 'checking'];
    for (const look of looks) {
      const { bg, fg } = barColours(look, c);
      expect({ look, ratio: contrastRatio(fg, bg) >= TEXT }).toEqual({ look, ratio: true });
    }
  });
});

describe('the appearances', () => {
  it('have a value for every role, and the dark page is dark and the light page light', () => {
    expect(Object.keys(darkColors).sort()).toEqual(Object.keys(lightColors).sort());
    for (const c of [lightColors, darkColors]) for (const v of Object.values(c)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
    expect(luminance(palettes.dark.background)).toBeLessThan(0.05);
    expect(luminance(palettes.dark.text)).toBeGreaterThan(0.7);
    expect(luminance(palettes.light.background)).toBeGreaterThan(0.85);
  });

  it('draws a signature in dark ink on white in both, as it is saved', () => {
    expect(contrastRatio(fixedColors.paperInk, fixedColors.paper)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(fixedColors.paperLine, fixedColors.paper)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it('keeps white text readable on the camera panels', () => {
    expect(contrastRatio(fixedColors.white, fixedColors.camera)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(fixedColors.white, fixedColors.cameraPrompt)).toBeGreaterThanOrEqual(7);
  });

  it('computes WCAG ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#123f80', '#ffffff')).toBeCloseTo(10.25, 2);
  });
});
