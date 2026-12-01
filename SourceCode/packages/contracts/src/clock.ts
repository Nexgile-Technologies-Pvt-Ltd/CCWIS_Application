/**
 * Time is injected, never read directly in domain code (engineering-standard §3, §6.11).
 * Instants are UTC; calendar dates are ISO `YYYY-MM-DD` strings computed in the agency time zone.
 */
export interface Clock {
  /** Current instant. */
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(Date.now()),
};

/** A clock fixed at a given instant, for tests and replays. */
export function fixedClock(instant: string | Date): Clock {
  const ms = new Date(instant).getTime();
  if (Number.isNaN(ms)) {
    throw new Error(`Invalid instant: ${String(instant)}`);
  }
  return { now: () => new Date(ms) };
}

/** Calendar date (YYYY-MM-DD) of an instant in an IANA time zone, e.g. the agency's. */
export function calendarDateIn(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Dependency-injection token for the Clock (NestJS and other hosts). */
export const CLOCK = Symbol.for('ccwis.clock');
