import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME_ID, resolveTheme } from './theme';

describe('resolveTheme', () => {
  it('returns the requested prototype theme', () => {
    expect(resolveTheme('contrast').id).toBe('contrast');
  });

  it('falls back to the default theme for unknown or missing ids', () => {
    expect(resolveTheme('neon').id).toBe(DEFAULT_THEME_ID);
    expect(resolveTheme(null).id).toBe(DEFAULT_THEME_ID);
  });
});
