import { describe, expect, it } from 'vitest';
import { localWeekdayHour } from './removal-rules.js';

describe('localWeekdayHour (office hours input, Q8-5)', () => {
  it('reads the weekday and hour in the agency time zone', () => {
    // 2026-10-09T00:30Z is Thursday 19:30 in Chicago and Friday 00:30 in UTC.
    const at = new Date('2026-10-09T00:30:00Z');
    expect(localWeekdayHour(at, 'America/Chicago')).toEqual({ weekday: 4, hour: 19 });
    expect(localWeekdayHour(at, 'UTC')).toEqual({ weekday: 5, hour: 0 });
  });

  it('numbers Sunday 7', () => {
    expect(localWeekdayHour(new Date('2026-10-11T15:00:00Z'), 'UTC')).toEqual({ weekday: 7, hour: 15 });
  });
});
