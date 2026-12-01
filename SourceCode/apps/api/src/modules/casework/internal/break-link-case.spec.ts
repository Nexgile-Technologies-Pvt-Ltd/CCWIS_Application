import { describe, expect, it } from 'vitest';
import { dayIn } from './break-link-checks.js';
import { birthdayAt } from './break-link-case.js';

describe('increment 283: the adoption case dates', () => {
  it('ends on the 18th birthday (ADP4-35); 29 February falls on 1 March in a common year', () => {
    expect(birthdayAt('2014-09-14', 18)).toBe('2032-09-14');
    expect(birthdayAt('2008-02-29', 18)).toBe('2026-03-01');
    expect(birthdayAt('2008-02-29', 16)).toBe('2024-02-29');
  });

  it('shows dates without times in the agency time zone (D19)', () => {
    const evening = new Date('2025-11-04T03:30:00Z'); // 3 November, 9:30 PM in Chicago
    expect(dayIn('America/Chicago', evening)).toBe('2025-11-03');
    expect(dayIn(undefined, evening)).toBe('2025-11-04');
    expect(dayIn('America/Chicago', null)).toBeNull();
  });
});
