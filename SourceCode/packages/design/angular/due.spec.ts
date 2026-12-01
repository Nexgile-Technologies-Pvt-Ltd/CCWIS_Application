import { afterEach, describe, expect, it } from 'vitest';
import { fromLocalInput, localInputValue, setDisplayTimeZone, shortDate, shortDateTime } from './due';

describe('agency time zone display (increment 181)', () => {
  afterEach(() => setDisplayTimeZone(undefined));

  it('shows an instant in the agency zone, whatever the browser zone', () => {
    setDisplayTimeZone('America/Chicago');
    // 02:51 UTC on 20 Oct is 9:51 PM on 19 Oct in Chicago (CDT, UTC-5).
    expect(shortDateTime('2026-10-20T02:51:00Z')).toMatch(/Oct 19.*9:51/);
    expect(shortDate('2026-10-20T02:51:00Z')).toMatch(/Oct 19, 2026/);
    setDisplayTimeZone('America/New_York');
    expect(shortDateTime('2026-10-20T02:51:00Z')).toMatch(/Oct 19.*10:51/);
  });

  it('shows a calendar date as it is', () => {
    setDisplayTimeZone('Pacific/Kiritimati');
    expect(shortDate('2026-11-01')).toMatch(/Nov 1, 2026/);
  });

  it('reads and writes datetime-local values as agency wall time', () => {
    setDisplayTimeZone('America/Chicago');
    expect(localInputValue('2026-10-20T02:51:00Z')).toBe('2026-10-19T21:51');
    expect(fromLocalInput('2026-10-19T21:51')).toBe('2026-10-20T02:51:00.000Z');
    // Winter time (CST, UTC-6) after the change on 1 Nov 2026.
    expect(fromLocalInput('2026-12-01T09:00')).toBe('2026-12-01T15:00:00.000Z');
    expect(localInputValue(fromLocalInput('2026-07-04T08:30'))).toBe('2026-07-04T08:30');
  });
});
