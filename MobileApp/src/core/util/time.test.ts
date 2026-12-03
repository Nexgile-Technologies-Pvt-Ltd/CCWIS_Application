import { createClock, measureOffset, toZonedIso, fromZonedWallClock, monthKey, dayOfMonth, ageOn, zoneOffsetMinutes } from './time';

const TZ = 'America/Chicago';

describe('time on the device (Spec, tech §3.2, §12.3)', () => {
  it('formats times with the America/Chicago offset in winter and summer', () => {
    expect(toZonedIso(Date.UTC(2026, 11, 1, 20, 5, 0), TZ)).toBe('2026-12-01T14:05:00-06:00');
    expect(toZonedIso(Date.UTC(2026, 6, 1, 19, 5, 0), TZ)).toBe('2026-07-01T14:05:00-05:00');
  });

  it('handles the daylight-saving change (8 March 2026, 2:00 → 3:00)', () => {
    const before = fromZonedWallClock({ year: 2026, month: 3, day: 8, hour: 1, minute: 30 }, TZ);
    const after = fromZonedWallClock({ year: 2026, month: 3, day: 8, hour: 3, minute: 30 }, TZ);
    expect(toZonedIso(before, TZ)).toBe('2026-03-08T01:30:00-06:00');
    expect(toZonedIso(after, TZ)).toBe('2026-03-08T03:30:00-05:00');
    expect(after - before).toBe(60 * 60000);
  });

  it('counts months and days in the agency zone, not UTC', () => {
    // 1 Dec 2026 03:00 UTC is still 30 Nov in Chicago.
    const ms = Date.UTC(2026, 11, 1, 3, 0, 0);
    expect(monthKey(ms, TZ)).toBe('2026-11');
    expect(dayOfMonth(ms, TZ)).toBe(30);
    expect(zoneOffsetMinutes(ms, TZ)).toBe(-360);
  });

  it('corrects a device clock running 10 minutes fast or 1 day slow', () => {
    const server = Date.UTC(2026, 11, 1, 15, 0, 0);
    for (const skew of [10 * 60000, -86400000]) {
      const device = server + skew;
      const offset = measureOffset(new Date(server + 100).toISOString(), device, device + 200);
      const clock = createClock(() => device + 200, offset);
      expect(Math.abs(clock.now() - (server + 200))).toBeLessThan(5);
      expect(clock.deviceNow()).toBe(device + 200);
    }
  });

  it('works out an age on a date', () => {
    expect(ageOn('2016-04-02', Date.UTC(2026, 3, 1, 18), TZ)).toBe(9);
    expect(ageOn('2016-04-02', Date.UTC(2026, 3, 2, 18), TZ)).toBe(10);
    expect(ageOn('bad', Date.now(), TZ)).toBeNull();
  });
});
