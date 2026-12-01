import { describe, expect, it } from 'vitest';
import { checkDates, LogBody, overlapping, periodsOverlap, serviceKey } from './service-log.rules.js';

const at = (iso: string) => new Date(iso);
const log = (id: string, start: string, end: string, extra: Record<string, unknown> = {}) => ({
  id,
  personIds: ['SYN-child'],
  serviceType: 'counseling' as string | null,
  service: 'Counseling',
  estimatedStart: at(start),
  estimatedEnd: at(end),
  ...extra,
});

/** Increment 237 (OOH-41): "estimated begin and end, with no overlapping dates or times". */
describe('service log rules', () => {
  it('treats back-to-back periods as not overlapping', () => {
    const a = { start: at('2026-11-09T15:00:00Z'), end: at('2026-11-09T16:00:00Z') };
    expect(periodsOverlap(a, { start: at('2026-11-09T16:00:00Z'), end: at('2026-11-09T17:00:00Z') })).toBe(
      false,
    );
    expect(periodsOverlap(a, { start: at('2026-11-09T15:59:00Z'), end: at('2026-11-09T17:00:00Z') })).toBe(
      true,
    );
    expect(periodsOverlap(a, { start: at('2026-11-09T14:00:00Z'), end: at('2026-11-09T18:00:00Z') })).toBe(
      true,
    );
  });

  it('compares the same service by type, else by name ignoring case and spacing', () => {
    expect(serviceKey({ serviceType: 'tutoring', service: 'Anything' })).toBe('type:tutoring');
    expect(serviceKey({ service: '  SYN  Parenting group ' })).toBe(
      serviceKey({ service: 'syn parenting group' }),
    );
  });

  it('finds an overlap only for the same client and the same service', () => {
    const others = [log('a', '2026-11-09T15:00:00Z', '2026-12-09T16:00:00Z')];
    const candidate = {
      personIds: ['SYN-child'],
      serviceType: 'counseling',
      service: 'Counseling',
      start: at('2026-12-01T15:00:00Z'),
      end: at('2026-12-20T15:00:00Z'),
    };
    expect(overlapping(candidate, others)?.id).toBe('a');
    expect(overlapping({ ...candidate, personIds: ['SYN-parent'] }, others)).toBeUndefined();
    expect(overlapping({ ...candidate, serviceType: 'tutoring' }, others)).toBeUndefined();
    // Updating a log does not clash with itself; a log without estimated dates never clashes.
    expect(overlapping({ ...candidate, id: 'a' }, others)).toBeUndefined();
    expect(
      overlapping(candidate, [{ ...others[0]!, estimatedStart: null, estimatedEnd: null }]),
    ).toBeUndefined();
  });

  it('refuses an estimated end at or before its begin, and actual dates out of order', () => {
    expect(() =>
      checkDates({ estimatedStart: at('2026-11-09T15:00:00Z'), estimatedEnd: at('2026-11-09T15:00:00Z') }),
    ).toThrow(/Estimated End Date/);
    expect(() => checkDates({ actualStart: '2026-11-10', actualEnd: '2026-11-09' })).toThrow(/end date/);
    expect(() => checkDates({ actualStart: '2026-11-09', actualEnd: '2026-11-09' })).not.toThrow();
  });

  it('takes instants with an offset for the estimated begin and end', () => {
    expect(LogBody.safeParse({ estimatedStart: '2026-11-09T09:00:00-06:00' }).success).toBe(true);
    expect(LogBody.safeParse({ estimatedStart: '2026-11-09 09:00' }).success).toBe(false);
    expect(LogBody.safeParse({ kind: 'paid' }).success).toBe(false);
  });
});
