import { describe, expect, it } from 'vitest';
import { daysInclusive, monthBounds, servicePeriod } from './months.js';

describe('monthly service periods', () => {
  it('knows the length of each month', () => {
    expect(monthBounds('2026-02')).toEqual({ first: '2026-02-01', last: '2026-02-28' });
    expect(monthBounds('2028-02').last).toBe('2028-02-29');
  });

  it('pays the whole month for a placement that spans it', () => {
    expect(servicePeriod('2026-09', '2026-08-15', null)).toEqual({
      from: '2026-09-01',
      to: '2026-09-30',
      days: 30,
    });
  });

  it('pays from the start day, and the end day goes to the next placement', () => {
    expect(servicePeriod('2026-09', '2026-09-10', '2026-09-20')).toEqual({
      from: '2026-09-10',
      to: '2026-09-19',
      days: 10,
    });
    expect(servicePeriod('2026-09', '2026-09-20', null)?.days).toBe(11);
  });

  it('has nothing to pay outside the placement', () => {
    expect(servicePeriod('2026-09', '2026-10-01', null)).toBeNull();
    expect(servicePeriod('2026-09', '2026-08-01', '2026-09-01')).toBeNull();
    expect(daysInclusive('2026-09-01', '2026-09-01')).toBe(1);
  });
});
