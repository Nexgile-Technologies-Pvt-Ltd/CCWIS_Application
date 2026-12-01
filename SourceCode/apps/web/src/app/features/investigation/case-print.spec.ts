import { describe, expect, it } from 'vitest';
import { timeLeft } from './case-print';

describe('timeLeft (increment 109, CJAMS response timer chip)', () => {
  const now = Date.parse('2026-10-08T12:00:00Z');
  it('counts down to the due date', () => {
    expect(timeLeft('2026-10-13T11:39:00Z', now)).toBe('4 days 23 h left');
    expect(timeLeft('2026-10-08T14:30:00Z', now)).toBe('2 h 30 min left');
  });
  it('says how long it is overdue', () => {
    expect(timeLeft('2026-10-08T11:34:00Z', now)).toBe('26 min overdue');
    expect(timeLeft('2026-10-07T12:00:00Z', now)).toBe('1 day 0 h overdue');
  });
  it('is empty without a due date', () => {
    expect(timeLeft(null, now)).toBe('');
  });
});
