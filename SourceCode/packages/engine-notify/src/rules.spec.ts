import { ValidationError } from '@ccwis/contracts';
import { describe, expect, it } from 'vitest';
import {
  assertSafeEmailSubject,
  channelsFor,
  isDueSoon,
  levelsReached,
  parseAudience,
  quietUntil,
} from './rules.js';

describe('notification rules (increment 162)', () => {
  it('parses audiences with alternatives and the area qualifier', () => {
    expect(parseAudience('payload:assignedTo|assignment:supervisor')).toEqual([
      { kind: 'payload', value: 'assignedTo', area: false },
      { kind: 'assignment', value: 'supervisor', area: false },
    ]);
    expect(parseAudience('capability:investigation.case.approve@area')).toEqual([
      { kind: 'capability', value: 'investigation.case.approve', area: true },
    ]);
    expect(parseAudience('owner')).toEqual([{ kind: 'owner', value: '', area: false }]);
  });

  it('refuses a malformed audience', () => {
    for (const bad of ['', 'everyone', 'role:', 'role:x@county', 'payload:a b'])
      expect(() => parseAudience(bad), bad).toThrow(ValidationError);
  });

  it('keeps names out of e-mail subjects', () => {
    const base = {
      key: 'synthetic',
      version: 1,
      channels: ['email' as const],
      body: 'Hello {{ childName }}',
    };
    expect(() =>
      assertSafeEmailSubject({ ...base, subject: 'CCWIS: {{ typeLabel }} {{recordLabel}}' }),
    ).not.toThrow();
    expect(() => assertSafeEmailSubject({ ...base, subject: 'About {{ childName }}' })).toThrow(
      ValidationError,
    );
  });

  it('chooses channels within what the agency allows', () => {
    const agency = { emailEnabled: true, digestAllowed: true };
    const mandatory = { mandatory: true, email: 'off' as const };
    const optional = { mandatory: false, email: 'immediate' as const };
    expect(channelsFor(mandatory, { inApp: false, email: 'daily' }, agency)).toEqual({
      inApp: true,
      email: 'daily',
    });
    expect(channelsFor(optional, { inApp: false }, agency)).toEqual({ inApp: false, email: 'immediate' });
    expect(channelsFor(optional, undefined, { ...agency, emailEnabled: false })).toEqual({
      inApp: true,
      email: 'off',
    });
    expect(channelsFor(optional, { email: 'daily' }, { ...agency, digestAllowed: false }).email).toBe(
      'immediate',
    );
  });

  it('finds the escalation levels a timer has reached', () => {
    const due = new Date('2026-11-01T12:00:00Z');
    const levels = [
      { level: 2, afterHours: 48, audience: 'role:director@area' },
      { level: 1, afterHours: 0, audience: 'owner' },
    ];
    expect(levelsReached(due, new Date('2026-11-01T11:59:00Z'), levels)).toEqual([]);
    expect(levelsReached(due, new Date('2026-11-01T12:00:00Z'), levels).map((l) => l.level)).toEqual([1]);
    expect(levelsReached(due, new Date('2026-11-03T12:00:00Z'), levels).map((l) => l.level)).toEqual([1, 2]);
  });

  it('knows when a timer is due soon', () => {
    const due = new Date('2026-11-02T12:00:00Z');
    expect(isDueSoon(due, new Date('2026-11-01T13:00:00Z'), 24)).toBe(true);
    expect(isDueSoon(due, new Date('2026-11-01T11:00:00Z'), 24)).toBe(false);
    expect(isDueSoon(due, new Date('2026-11-02T12:30:00Z'), 24)).toBe(false);
    expect(isDueSoon(due, new Date('2026-11-02T11:00:00Z'), 0)).toBe(false);
  });

  it('holds e-mail during quiet hours, across midnight, in the agency time zone', () => {
    const tz = 'America/Chicago'; // UTC-6 in November
    // 23:30 local, quiet 22:00–07:00 → until 07:00 local (13:00Z next day).
    expect(quietUntil(new Date('2026-11-02T05:30:00Z'), tz, '22:00', '07:00')?.toISOString()).toBe(
      '2026-11-02T13:00:00.000Z',
    );
    // 12:00 local: not quiet.
    expect(quietUntil(new Date('2026-11-02T18:00:00Z'), tz, '22:00', '07:00')).toBeNull();
    // Same-day range 12:00–13:00, at 12:15 local.
    expect(quietUntil(new Date('2026-11-02T18:15:00Z'), tz, '12:00', '13:00')?.toISOString()).toBe(
      '2026-11-02T19:00:00.000Z',
    );
    expect(quietUntil(new Date('2026-11-02T18:15:00Z'), tz, null, '13:00')).toBeNull();
  });
});
