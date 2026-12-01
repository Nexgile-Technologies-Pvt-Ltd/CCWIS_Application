import { describe, expect, it } from 'vitest';
import {
  clampLocalDateTime,
  formatLocalDateTime,
  from12Hour,
  hourOptions,
  hourStep,
  minuteOptions,
  minuteStep,
  parseLocalDateTime,
  snapDown,
  stepHasSeconds,
  to12Hour,
} from './date-time-value';

describe('datetime-local values for the date-and-time picker (Phase 2, G)', () => {
  it('parses the native format and rejects anything else', () => {
    expect(parseLocalDateTime('2026-11-04T10:05')).toEqual({
      year: 2026,
      month: 11,
      day: 4,
      hour: 10,
      minute: 5,
      second: 0,
    });
    expect(parseLocalDateTime('2026-11-04T10:05:30')?.second).toBe(30);
    expect(parseLocalDateTime('2026-11-04T10:05:30.250')?.second).toBe(30);
    expect(parseLocalDateTime('')).toBeNull();
    expect(parseLocalDateTime(null)).toBeNull();
    expect(parseLocalDateTime('2026-11-04')).toBeNull();
    expect(parseLocalDateTime('2026-02-30T10:00')).toBeNull();
    expect(parseLocalDateTime('2026-13-01T10:00')).toBeNull();
    expect(parseLocalDateTime('2026-11-04T24:00')).toBeNull();
    expect(parseLocalDateTime('2026-11-04T10:00Z')).toBeNull();
    expect(parseLocalDateTime('2024-02-29T00:00')?.day).toBe(29);
  });

  it('formats exactly as the native control does, with no time-zone shift', () => {
    const v = { year: 1968, month: 3, day: 7, hour: 0, minute: 9, second: 5 };
    expect(formatLocalDateTime(v)).toBe('1968-03-07T00:09');
    expect(formatLocalDateTime(v, true)).toBe('1968-03-07T00:09:05');
    // Round trip keeps the string unchanged.
    for (const s of ['2026-11-04T23:59', '2000-01-01T00:00', '2026-03-08T02:30']) {
      expect(formatLocalDateTime(parseLocalDateTime(s)!)).toBe(s);
    }
  });

  it('derives the time lists from step', () => {
    expect(minuteStep(null)).toBe(1);
    expect(minuteStep('60')).toBe(1);
    expect(minuteStep('900')).toBe(15);
    expect(minuteStep('420')).toBe(1); // 7 minutes do not divide an hour
    expect(minuteStep('30')).toBe(1);
    expect(minuteStep('7200')).toBe(60);
    expect(hourStep('7200')).toBe(2);
    expect(hourStep('900')).toBe(1);
    expect(stepHasSeconds(null)).toBe(false);
    expect(stepHasSeconds('60')).toBe(false);
    expect(stepHasSeconds('30')).toBe(true);
    expect(stepHasSeconds('any')).toBe(false);
    expect(minuteOptions(15)).toEqual([0, 15, 30, 45]);
    expect(minuteOptions(60)).toEqual([0]);
    expect(minuteOptions(1)).toHaveLength(60);
    expect(hourOptions(6)).toEqual([0, 6, 12, 18]);
    expect(snapDown(37, [0, 15, 30, 45])).toBe(30);
    expect(snapDown(0, [0, 15])).toBe(0);
  });

  it('converts between the 24-hour value and a 12-hour display', () => {
    expect(to12Hour(0)).toEqual([12, 'AM']);
    expect(to12Hour(11)).toEqual([11, 'AM']);
    expect(to12Hour(12)).toEqual([12, 'PM']);
    expect(to12Hour(23)).toEqual([11, 'PM']);
    for (let h = 0; h < 24; h++) {
      const [h12, half] = to12Hour(h);
      expect(from12Hour(h12, half)).toBe(h);
    }
  });

  it('keeps a value inside min and max', () => {
    const min = '2026-11-01T08:00';
    const max = '2026-11-30T17:30';
    expect(clampLocalDateTime('2026-11-15T12:00', min, max)).toBe('2026-11-15T12:00');
    expect(clampLocalDateTime('2026-11-01T07:59', min, max)).toBe(min);
    expect(clampLocalDateTime('2026-10-01T09:00', min, max)).toBe(min);
    expect(clampLocalDateTime('2026-11-30T17:31', min, max)).toBe(max);
    expect(clampLocalDateTime('2026-11-15T12:00', '', undefined)).toBe('2026-11-15T12:00');
    expect(clampLocalDateTime('2026-11-15T12:00', 'junk', null)).toBe('2026-11-15T12:00');
    expect(clampLocalDateTime('2026-11-01T08:00', '2026-11-01T08:00:30', null, true)).toBe(
      '2026-11-01T08:00:30',
    );
  });
});
