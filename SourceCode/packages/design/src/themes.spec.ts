import { describe, expect, it } from 'vitest';
import { REQUIRED_TOKENS, THEMES, contrastRatio } from './index.js';

describe('design tokens from the prototype', () => {
  it('ship the seven prototype themes, including dark and high contrast, then the added ones', () => {
    expect(THEMES.map((t) => t.id)).toEqual([
      'blue',
      'green',
      'orange',
      'north',
      'light',
      'dark',
      'contrast',
      // Missouri RFP (2026-11-10): the Missouri DSS colours, light and dark.
      'missouri',
      'missouri-dark',
    ]);
    expect(THEMES.find((t) => t.id === 'missouri')?.name).toBe('Missouri');
    expect(THEMES.find((t) => t.id === 'missouri-dark')?.name).toBe('Missouri dark');
  });

  // Missouri RFP: the header bar may be a gradient (`--header-fill`); the header text keeps 7:1 on
  // every colour in it, and without one the bar is the plain header colour.
  it.each(THEMES.map((t) => [t.id, t] as const))(
    'theme %s keeps the header text readable on its fill',
    (_id, theme) => {
      const fill = theme.tokens['--header-fill'] ?? '';
      const stops = fill.match(/#[0-9a-f]{6}/gi) ?? [];
      expect(stops.length).toBeGreaterThan(0);
      for (const stop of stops)
        expect(contrastRatio(theme.tokens['--header-text'] ?? '', stop), stop).toBeGreaterThanOrEqual(7);
    },
  );

  it.each(THEMES.map((t) => [t.id, t] as const))('theme %s defines every required token', (_id, theme) => {
    for (const token of REQUIRED_TOKENS) expect(theme.tokens[token]).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it.each(THEMES.map((t) => [t.id, t] as const))(
    'theme %s meets WCAG AA for body text (4.5:1)',
    (_id, theme) => {
      expect(contrastRatio(theme.tokens['--text'] ?? '', theme.tokens['--bg'] ?? '')).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrastRatio(theme.tokens['--muted'] ?? '', theme.tokens['--bg'] ?? '')).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(
        contrastRatio(theme.tokens['--header-text'] ?? '', theme.tokens['--header'] ?? ''),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(theme.tokens['--nav-text'] ?? '', theme.tokens['--primary-darker'] ?? ''),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  // Increment 192: the derived colour roles (subtle tone fills, raised surface) keep body and muted
  // text readable, so widgets and chips can sit on them in every theme, dark and high contrast included.
  it.each(THEMES.map((t) => [t.id, t] as const))(
    'theme %s keeps text at 4.5:1 on the derived surfaces',
    (_id, theme) => {
      for (const role of ['primary', 'info', 'success', 'warning', 'error']) {
        const fill = theme.tokens[`--${role}-subtle`] ?? '';
        expect(fill).toMatch(/^#[0-9a-f]{6}$/i);
        expect(contrastRatio(theme.tokens['--text'] ?? '', fill)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(theme.tokens['--muted'] ?? '', fill)).toBeGreaterThanOrEqual(4.5);
      }
      const raised = theme.tokens['--surface-raised'] ?? '';
      expect(contrastRatio(theme.tokens['--muted'] ?? '', raised)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(theme.tokens['--link'] ?? '', raised)).toBeGreaterThanOrEqual(4.5);
      expect(theme.tokens['--elev-1']).toBeTruthy();
    },
  );

  // Increment 195: the refreshed palette (packages/design/tokens/palette.json). Actions, links and
  // status words read as text on the page and on the sunken surface (the navigation band), filled
  // buttons and badges keep their page-coloured text readable, and focus and accents stay visible.
  it.each(THEMES.map((t) => [t.id, t] as const))(
    'theme %s palette keeps actions and tones readable',
    (_id, theme) => {
      const t = (k: string): string => theme.tokens[k] ?? '';
      for (const surface of ['--bg', '--bg-alt']) {
        for (const fg of [
          '--primary',
          '--primary-dark',
          '--link',
          '--error',
          '--success',
          '--text',
          '--muted',
        ])
          expect(contrastRatio(t(fg), t(surface)), `${fg} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
      // The current navigation item: the darker primary on the page background and on the primary tint.
      expect(contrastRatio(t('--primary-dark'), t('--primary-subtle'))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t('--info'), t('--bg'))).toBeGreaterThanOrEqual(4.5);
      for (const non of ['--focus', '--accent', '--primary'])
        expect(contrastRatio(t(non), t('--bg')), `${non} as a non-text colour`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(t('--focus'), t('--header')), 'focus ring on the header').toBeGreaterThanOrEqual(
        3,
      );
    },
  );

  // Increment 224 (intake redesign, docs/design/intake-mockups-2026-11-05.md): a dark header with
  // light text, a light grey-blue canvas under white cards, the orange record accent, and filled
  // chips, pagers and today's day box in the darker primary with the navigation text.
  it.each(THEMES.map((t) => [t.id, t] as const))(
    'theme %s keeps the intake redesign readable (header, canvas, accent, filled chips)',
    (_id, theme) => {
      const t = (k: string): string => theme.tokens[k] ?? '';
      for (const fg of ['--text', '--muted', '--link', '--primary', '--primary-dark', '--error', '--success'])
        expect(contrastRatio(t(fg), t('--canvas')), `${fg} on the canvas`).toBeGreaterThanOrEqual(4.5);
      for (const surface of ['--bg', '--canvas'])
        expect(contrastRatio(t('--highlight'), t(surface)), `accent on ${surface}`).toBeGreaterThanOrEqual(
          4.5,
        );
      expect(contrastRatio(t('--header-text'), t('--header')), 'header text').toBeGreaterThanOrEqual(7);
      expect(contrastRatio(t('--nav-text'), t('--primary-darker')), 'filled chip').toBeGreaterThanOrEqual(
        4.5,
      );
      expect(
        contrastRatio(t('--focus'), t('--header')),
        'focus ring on the dark header',
      ).toBeGreaterThanOrEqual(3);
    },
  );

  // Missouri RFP: warning pills and badges read at 4.5:1 on the page and on the warning tint, even
  // with a bright warning (#ffcc05); the generator darkens the mix only where it must.
  it.each(THEMES.map((t) => [t.id, t] as const))('theme %s keeps warning words readable', (_id, theme) => {
    const t = (k: string): string => theme.tokens[k] ?? '';
    expect(contrastRatio(t('--warning-ink'), t('--bg'))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t('--warning-ink'), t('--warning-subtle'))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t('--on-warning'), t('--warning')), 'text on a warning fill').toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it('computes known contrast ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });
});
