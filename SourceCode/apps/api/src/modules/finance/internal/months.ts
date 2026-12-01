/** Calendar helpers for monthly payments (pure; dates are `YYYY-MM-DD` in the agency's time zone). */
export function monthBounds(month: string): { first: string; last: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(last).padStart(2, '0')}` };
}

export function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function daysInclusive(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/**
 * The part of a placement inside a month. The day a placement ends is paid to the next placement
 * (the child sleeps there), so the service period ends the day before.
 */
export function servicePeriod(
  month: string,
  start: string,
  end: string | null,
): { from: string; to: string; days: number } | null {
  const { first, last } = monthBounds(month);
  const from = start > first ? start : first;
  const lastNight = end ? addDays(end, -1) : last;
  const to = lastNight < last ? lastNight : last;
  if (to < from) return null;
  return { from, to, days: daysInclusive(from, to) };
}
