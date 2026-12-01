import { describe, expect, it } from 'vitest';
import { localMonth } from './contact.service.js';

describe('localMonth', () => {
  it('uses the agency time zone, not UTC, at a month boundary', () => {
    const lateEvening = new Date('2026-11-01T03:30:00Z');
    expect(localMonth(lateEvening, 'America/Chicago')).toBe('2026-10');
    expect(localMonth(lateEvening, 'UTC')).toBe('2026-11');
  });
});
