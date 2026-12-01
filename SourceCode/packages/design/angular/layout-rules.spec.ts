import { describe, expect, it } from 'vitest';
import { railOpen } from './layout-rules';

describe('right rail open or collapsed (increment 199)', () => {
  const base = { override: null, wide: true, phone: false, pref: null };
  it('is open on wide screens unless the user collapsed it there', () => {
    expect(railOpen(base)).toBe(true);
    expect(railOpen({ ...base, pref: false })).toBe(false);
    expect(railOpen({ ...base, pref: true })).toBe(true);
  });
  it('starts collapsed at tablet widths and open on phones, whatever the wide-screen choice', () => {
    expect(railOpen({ ...base, wide: false })).toBe(false);
    expect(railOpen({ ...base, wide: false, pref: true })).toBe(false);
    expect(railOpen({ ...base, wide: false, phone: true, pref: false })).toBe(true);
  });
  it('follows a choice made for the moment', () => {
    expect(railOpen({ ...base, wide: false, override: true })).toBe(true);
    expect(railOpen({ ...base, override: false })).toBe(false);
  });
});
