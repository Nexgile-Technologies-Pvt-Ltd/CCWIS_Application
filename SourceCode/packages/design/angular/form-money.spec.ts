import { describe, expect, it } from 'vitest';
import { centsToDollars, dollarsToCents } from './form-money';

describe('currency fields are typed in dollars and stored in cents (video 15b, B14)', () => {
  it('turns typed dollars into integer cents', () => {
    expect(dollarsToCents('2500')).toBe(250000);
    expect(dollarsToCents('400.50')).toBe(40050);
    expect(dollarsToCents('0.1')).toBe(10);
    expect(dollarsToCents('19.99')).toBe(1999);
    expect(dollarsToCents('')).toBeNull();
    expect(dollarsToCents('  ')).toBeNull();
  });

  it('shows stored cents as dollars', () => {
    expect(centsToDollars(250000)).toBe('2500');
    expect(centsToDollars(40050)).toBe('400.50');
    expect(centsToDollars(5)).toBe('0.05');
    expect(centsToDollars(null)).toBe('');
    expect(centsToDollars(undefined)).toBe('');
  });

  it('round-trips', () => {
    for (const c of [0, 1, 99, 100, 123456, 1999]) expect(dollarsToCents(centsToDollars(c))).toBe(c);
  });
});
