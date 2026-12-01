import { describe, expect, it } from 'vitest';
import { SYNTHETIC_PREFIX, SyntheticData } from './synthetic.js';

describe('synthetic data generator', () => {
  it('is deterministic per seed', () => {
    const a = new SyntheticData(42).person('2026-10-07', 6);
    const b = new SyntheticData(42).person('2026-10-07', 6);
    expect(a).toEqual(b);
  });

  it('marks every identifier as synthetic', () => {
    const data = new SyntheticData(7);
    const person = data.person('2026-10-07', 30);
    expect(person.personNumber.startsWith(`${SYNTHETIC_PREFIX}-P-`)).toBe(true);
    expect(data.id('C')).toBe('SYN-C-000002');
  });

  it('produces a birth date of the requested age', () => {
    const person = new SyntheticData(3).person('2026-10-07', 10);
    expect(person.birthDate).toMatch(/^2016-\d{2}-\d{2}$/);
  });
});
