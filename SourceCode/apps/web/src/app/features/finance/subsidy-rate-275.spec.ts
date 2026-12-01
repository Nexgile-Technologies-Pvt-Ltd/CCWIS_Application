import { describe, expect, it } from 'vitest';
import { dailyCents, defaultEnd, PROGRAM_WORDS, parseDollars, rateStatus, usd } from './subsidy-rate-ui';

/** Increment 275 (GAP3-10…3-21, ADP3-35…3-42): the rate periods' words and previews. Synthetic data. */
const P = { monthsPerYear: 12, daysPerYear: 365, rateMaxDays: 365, rateDefaultYears: 1 };

describe('subsidy rate periods (increment 275)', () => {
  it('shows the video statuses in words, and an early end apart', () => {
    expect(rateStatus({ status: 'incomplete', endEarly: false })).toEqual({
      text: 'Incomplete',
      tone: 'neutral',
    });
    expect(rateStatus({ status: 'review', endEarly: false }).text).toBe('Review');
    expect(rateStatus({ status: 'review', endEarly: true }).text).toBe('Review (early end)');
    expect(rateStatus({ status: 'approved', endEarly: false }).tone).toBe('success');
    expect(rateStatus({ status: 'denied', endEarly: false }).text).toBe('Denied');
  });

  it('reads dollars as cents and shows cents as dollars', () => {
    expect(parseDollars('550')).toBe(55000);
    expect(parseDollars('$1,250.5')).toBe(125050);
    expect(parseDollars('12.345')).toBeNull();
    expect(parseDollars('abc')).toBeNull();
    expect(usd(55000)).toBe('$550.00');
  });

  it('previews the daily rate (Q9) and the default end (1 year − 1 day, at most 365 days)', () => {
    expect(dailyCents(55000, P)).toBe(1808);
    expect(dailyCents(50000, P)).toBe(1644);
    expect(defaultEnd('2025-01-29', P)).toBe('2026-01-28');
    expect(defaultEnd('2025-11-03', P)).toBe('2026-11-02');
    // A year holding 29 February would be 366 days: it ends a day earlier.
    expect(defaultEnd('2027-03-01', P)).toBe('2028-02-28');
    expect(defaultEnd('', P)).toBe('');
  });

  it('uses each video’s words for its program', () => {
    expect(PROGRAM_WORDS.guardianship).toMatchObject({ title: 'Rate list', begin: 'Rate begin date' });
    expect(PROGRAM_WORDS.adoption).toMatchObject({
      title: 'Adoption subsidy rates',
      amount: 'Monthly payment amount',
    });
  });
});
