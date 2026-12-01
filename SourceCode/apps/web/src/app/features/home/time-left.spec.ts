import { describe, expect, it } from 'vitest';
import { cjamsTimeLeft } from './time-left';

const now = Date.parse('2026-11-01T17:13:00Z');

describe('cjamsTimeLeft (increment 157, CJAMS TIME LEFT)', () => {
  it('counts down to the decision in hours and minutes', () => {
    expect(cjamsTimeLeft('pending-approval', '2026-11-01T19:11:00Z', now)).toBe('1 Hours 58 Mins');
  });

  it('says how long a decision is overdue, with days and months', () => {
    expect(cjamsTimeLeft('pending-approval', '2026-10-25T15:03:00Z', now)).toBe(
      '7 Days 2 Hours 10 Mins Overdue',
    );
    expect(cjamsTimeLeft('pending-approval', '2026-08-01T17:13:00Z', now)).toBe(
      '3 Months 2 Days 0 Hours 0 Mins Overdue',
    );
  });

  it('shows Non CPS without a clock and nothing once decided', () => {
    expect(cjamsTimeLeft('pending-approval', null, now)).toBe('-- Non CPS --');
    expect(cjamsTimeLeft('screened-in', '2026-11-01T19:11:00Z', now)).toBe('');
  });
});
