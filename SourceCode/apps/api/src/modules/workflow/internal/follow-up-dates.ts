/**
 * Increment 205: the timer key of a follow-up due item and its due instant. The key is
 * `assessment-follow-up:<follow-up kind>:<what raised it>` (an assessment instance, or the person a
 * health record is about); the notification reminders read the part before the first ':'.
 */
export const FOLLOW_UP_TIMER = 'assessment-follow-up';

export const followUpKey = (followUp: string, source: string): string =>
  `${FOLLOW_UP_TIMER}:${followUp}:${source}`;

/** The follow-up kind of a timer key. */
export const followUpOf = (key: string): string => key.split(':')[1] ?? '';

/** What raised it (assessment or person id), or null. */
export const sourceOf = (key: string): string | null => key.split(':')[2] || null;

/** A calendar date plus whole days (YYYY-MM-DD). */
export function dayAfter(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + Math.max(0, Math.trunc(days)))).toISOString().slice(0, 10);
}

/** The last second of a calendar day in an IANA time zone, as an instant. */
export function endOfDayIn(day: string, timeZone: string): Date {
  const guess = new Date(`${day}T23:59:59Z`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(guess)
      .map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(
    Number(parts['year']),
    Number(parts['month']) - 1,
    Number(parts['day']),
    Number(parts['hour']),
    Number(parts['minute']),
    Number(parts['second']),
  );
  return new Date(guess.getTime() - (wall - guess.getTime()));
}
