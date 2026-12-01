/**
 * The instant `days` business days after `from`, counted in the agency's time zone: Saturdays,
 * Sundays and the agency's holidays (code table agency-holiday, increment 130) are skipped
 * (increment 80; Minn. Stat. 260.765 subd. 2 "excluding weekends and holidays"). Pure: no clock.
 */
export function addBusinessDays(
  from: Date,
  days: number,
  timeZone: string,
  holidays: ReadonlySet<string> = new Set(),
): Date {
  const weekday = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(d);
  const dateOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(d);
  let at = from;
  let left = days;
  while (left > 0) {
    at = new Date(at.getTime() + 86_400_000);
    if (!['Sat', 'Sun'].includes(weekday(at)) && !holidays.has(dateOf(at))) left -= 1;
  }
  return at;
}

/**
 * Increment 124: the calendar day `days` working days after `day` (yyyy-mm-dd); Saturdays, Sundays
 * and the agency's holidays (increment 130) are skipped. Pure: no clock.
 */
export function addBusinessDaysOn(
  day: string,
  days: number,
  holidays: ReadonlySet<string> = new Set(),
): string {
  let at = new Date(`${day}T12:00:00Z`);
  let left = days;
  while (left > 0) {
    at = new Date(at.getTime() + 86_400_000);
    const on = at.toISOString().slice(0, 10);
    if (at.getUTCDay() !== 0 && at.getUTCDay() !== 6 && !holidays.has(on)) left -= 1;
  }
  return at.toISOString().slice(0, 10);
}
