import { describe, expect, it } from 'vitest';
import { dayAfter, endOfDayIn, followUpKey, followUpOf, sourceOf } from './follow-up-dates.js';

describe('follow-up due items (increment 205)', () => {
  it('keys a due item by kind and what raised it', () => {
    const key = followUpKey('in-home-safety-assessment', 'SYN-A1');
    expect(key).toBe('assessment-follow-up:in-home-safety-assessment:SYN-A1');
    expect(followUpOf(key)).toBe('in-home-safety-assessment');
    expect(sourceOf(key)).toBe('SYN-A1');
    expect(sourceOf(followUpKey('placement-request', ''))).toBeNull();
    // The notification reminders read the part before the first ':'.
    expect(key.split(':')[0]).toBe('assessment-follow-up');
  });

  it('adds whole days to a calendar date, across months and years', () => {
    expect(dayAfter('2026-11-04', 5)).toBe('2026-11-09');
    expect(dayAfter('2026-12-30', 3)).toBe('2027-01-02');
    expect(dayAfter('2026-11-04', 0)).toBe('2026-11-04');
    expect(dayAfter('2026-11-04', -2)).toBe('2026-11-04');
  });

  it('is due at the end of the day in the agency time zone', () => {
    expect(endOfDayIn('2026-11-09', 'America/Chicago').toISOString()).toBe('2026-11-10T05:59:59.000Z');
    expect(endOfDayIn('2026-07-09', 'America/New_York').toISOString()).toBe('2026-07-10T03:59:59.000Z');
    expect(endOfDayIn('2026-11-09', 'UTC').toISOString()).toBe('2026-11-09T23:59:59.000Z');
  });
});
