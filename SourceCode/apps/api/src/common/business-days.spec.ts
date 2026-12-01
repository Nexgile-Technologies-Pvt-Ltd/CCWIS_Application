import { describe, expect, it } from 'vitest';
import { addBusinessDays, addBusinessDaysOn } from './business-days.js';

describe('addBusinessDays (MIFPA voluntary placement notice, increment 80)', () => {
  const tz = 'America/Chicago';

  it('skips weekends: 7 business days from a Wednesday is the Friday of the next week', () => {
    // 2026-10-14 is a Wednesday; noon in Chicago.
    const from = new Date('2026-10-14T17:00:00Z');
    expect(addBusinessDays(from, 7, tz).toISOString()).toBe('2026-10-23T17:00:00.000Z');
  });

  it('from a Saturday the count starts on Monday', () => {
    const from = new Date('2026-10-17T17:00:00Z');
    expect(addBusinessDays(from, 1, tz).toISOString()).toBe('2026-10-19T17:00:00.000Z');
  });
});

describe('addBusinessDaysOn (increment 124)', () => {
  it('skips the weekend: 7 working days after Thursday 2026-10-22 is Monday 2026-11-02', () => {
    expect(addBusinessDaysOn('2026-10-22', 7)).toBe('2026-11-02');
  });
  it('a day after Friday is Monday', () => {
    expect(addBusinessDaysOn('2026-10-23', 1)).toBe('2026-10-26');
  });
});

describe('agency holidays (increment 130)', () => {
  const holidays = new Set(['2026-11-26', '2026-12-25']);
  it('skips a holiday: 2 working days after Wednesday 2026-11-25 (Thanksgiving next day) is Monday', () => {
    expect(addBusinessDaysOn('2026-11-25', 2, holidays)).toBe('2026-11-30');
    expect(addBusinessDaysOn('2026-11-25', 2)).toBe('2026-11-27');
  });
  it('counts in the agency time zone: a business day after Thursday 2026-12-24 is Monday 2026-12-28', () => {
    const from = new Date('2026-12-24T15:00:00Z');
    expect(addBusinessDays(from, 1, 'America/Chicago', holidays).toISOString()).toBe(
      '2026-12-28T15:00:00.000Z',
    );
  });
});
