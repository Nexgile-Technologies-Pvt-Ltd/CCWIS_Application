import type { GlanceDay } from '@ccwis/design/angular';

const DAY = 86_400_000;

/**
 * Increment 254 (look kit rollout): Monday to Friday of the week starting `monday` (yyyy-mm-dd),
 * with how many of `dueAts` (ISO instants) fall on each day; `day` turns an instant into the
 * agency's yyyy-mm-dd (`agencyToday`). Pure; the page passes only open items.
 */
export function weekCounts(
  dueAts: readonly string[],
  monday: string,
  today: string,
  day: (iso: string) => string,
): GlanceDay[] {
  const counts = new Map<string, number>();
  for (const at of dueAts) {
    const d = day(at);
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  const start = Date.parse(`${monday}T12:00:00Z`);
  return Array.from({ length: 5 }, (_, n) => {
    const date = new Date(start + n * DAY).toISOString().slice(0, 10);
    return { date, count: counts.get(date) ?? 0, today: date === today };
  });
}
