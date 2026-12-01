import { describe, expect, it } from 'vitest';
import {
  HTTP_STATUS_BY_CATEGORY,
  InvalidTransitionError,
  MoneySchema,
  calendarDateIn,
  eventName,
  fixedClock,
  isEventName,
  isPermissionKey,
  permissionKey,
  PhoneExtensionSchema,
  PhoneSchema,
  phoneLine,
} from './index.js';

describe('naming conventions', () => {
  it('accepts module.resource.action permission keys', () => {
    expect(permissionKey('intake', 'report', 'submit')).toBe('intake.report.submit');
    expect(isPermissionKey('intake.report')).toBe(false);
    expect(isPermissionKey('Intake.Report.Submit')).toBe(false);
  });

  it('accepts module.Entity.PastTense.vN event names', () => {
    expect(eventName('case', 'Case', 'Opened')).toBe('case.Case.Opened.v1');
    expect(isEventName('case.Case.Opened')).toBe(false);
    expect(() => eventName('case', 'case', 'opened')).toThrow();
  });
});

describe('domain errors', () => {
  it('carry a stable code and map to an HTTP status in one place', () => {
    const err = new InvalidTransitionError('Cannot close an open investigation');
    expect(err.code).toBe('INVALID_TRANSITION');
    expect(HTTP_STATUS_BY_CATEGORY[err.category]).toBe(422);
    expect(err).toBeInstanceOf(Error);
  });
});

describe('clock and dates', () => {
  it('computes the calendar date in the agency time zone, not UTC', () => {
    const clock = fixedClock('2026-10-08T03:30:00Z');
    expect(calendarDateIn(clock.now(), 'America/Chicago')).toBe('2026-10-07');
    expect(calendarDateIn(clock.now(), 'UTC')).toBe('2026-10-08');
  });

  it('rejects an invalid instant', () => {
    expect(() => fixedClock('not a date')).toThrow();
  });
});

describe('money', () => {
  it('is integer cents only', () => {
    expect(MoneySchema.safeParse({ cents: 1050, currency: 'USD' }).success).toBe(true);
    expect(MoneySchema.safeParse({ cents: 10.5, currency: 'USD' }).success).toBe(false);
  });
});

describe('staff phone (increment 222)', () => {
  it('accepts the forms engine phone forms and trims', () => {
    for (const ok of ['555-555-0101', '(555) 555-0101', '+1 555 555 0101', '5555550101'])
      expect(PhoneSchema.safeParse(ok).success).toBe(true);
    expect(PhoneSchema.parse(' 555-0101 ')).toBe('555-0101');
    for (const bad of ['call me', '555', '555-555-0101 x12', '1'.repeat(21)])
      expect(PhoneSchema.safeParse(bad).success).toBe(false);
  });
  it('takes a digits-only extension and joins it for display', () => {
    expect(PhoneExtensionSchema.safeParse('12').success).toBe(true);
    expect(PhoneExtensionSchema.safeParse('x12').success).toBe(false);
    expect(phoneLine('555-555-0101', '12')).toBe('555-555-0101 ext. 12');
    expect(phoneLine('555-555-0101', null)).toBe('555-555-0101');
    expect(phoneLine(null, '12')).toBeNull();
  });
});
