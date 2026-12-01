/**
 * Increment 157 (CJAMS INTAKE SUMMARY "TIME LEFT", video 1 f0065 and f0066): the time to the
 * screening decision in CJAMS words, e.g. "1 Hours 58 Mins" or "9 Months 6 Days 19 Hours 13 Mins
 * Overdue"; "-- Non CPS --" when the purpose runs no screening clock; blank once decided. A month
 * counts as 30 days.
 */
export function cjamsTimeLeft(status: string, dueAt: string | null, now: number): string {
  if (status !== 'pending-approval') return '';
  if (!dueAt) return '-- Non CPS --';
  const ms = Date.parse(dueAt) - now;
  const mins = Math.floor(Math.abs(ms) / 60_000);
  const days = Math.floor(mins / 1440);
  const parts: [number, string][] = [
    [Math.floor(days / 30), 'Months'],
    [days % 30, 'Days'],
    [Math.floor((mins % 1440) / 60), 'Hours'],
    [mins % 60, 'Mins'],
  ];
  const first = parts.findIndex(([n]) => n > 0);
  const text = (first < 0 ? [[0, 'Mins'] as [number, string]] : parts.slice(first))
    .map(([n, unit]) => `${n} ${unit}`)
    .join(' ');
  return ms < 0 ? `${text} Overdue` : text;
}
