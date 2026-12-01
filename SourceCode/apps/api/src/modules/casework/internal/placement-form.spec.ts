import { describe, expect, it } from 'vitest';
import { exitBound, overlapsToMinute } from './placement-form.js';

const at = (hhmmss: string) => new Date(`2026-10-01T${hhmmss}Z`);

/** Increment 243 (B6): an overlap with another placement for the child is blocked, to the minute. */
describe('overlapsToMinute', () => {
  it('lets a placement begin in the minute the other one ends', () => {
    expect(overlapsToMinute(at('10:00:00'), null, at('08:00:00'), at('10:00:00'))).toBe(false);
    expect(overlapsToMinute(at('10:00:59'), null, at('08:00:00'), at('10:00:30'))).toBe(false);
  });

  it('blocks a placement that begins a minute before the other one ends', () => {
    expect(overlapsToMinute(at('09:59:00'), null, at('08:00:00'), at('10:00:00'))).toBe(true);
  });

  it('treats an open end as running on', () => {
    expect(overlapsToMinute(at('12:00:00'), null, at('08:00:00'), null)).toBe(true);
    expect(overlapsToMinute(at('06:00:00'), at('08:00:00'), at('08:00:00'), null)).toBe(false);
    expect(overlapsToMinute(at('06:00:00'), at('08:01:00'), at('08:00:00'), null)).toBe(true);
  });
});

/**
 * Increment 286 (found by the guardianship live walk): the agreement start bounds the exit from the
 * care the agreement follows; a re-entry removal after that start ends in an exit home with no bound.
 */
describe('exitBound', () => {
  it('bounds the exit from a removal that began on or before the agreement start', () => {
    expect(exitBound('2026-10-03', '2026-02-15')).toBe('2026-10-03');
    expect(exitBound('2026-10-03', '2026-10-03')).toBe('2026-10-03');
  });

  it('has no bound for a re-entry after the agreement start, or without an agreement', () => {
    expect(exitBound('2026-10-03', '2026-10-23')).toBeNull();
    expect(exitBound(null, '2026-02-15')).toBeNull();
  });
});
