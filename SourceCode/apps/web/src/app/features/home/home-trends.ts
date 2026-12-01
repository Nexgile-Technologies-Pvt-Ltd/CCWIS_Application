import type { DueDay } from '@ccwis/design/angular';
import type { QueueView } from '../../core/api/ccwis-api';

/**
 * Increment 192 (docs/design/ux-redesign-2026-11.md "Role dashboards"): the due strip and the trend
 * sparkline of the workspace, from data the workspace already loads (the queue and the user's
 * reports or cases). Dates are agency calendar days (yyyy-mm-dd).
 */
const DAY = 86_400_000;

/** Open work per calendar day, from today on (overdue work is counted separately). */
export function dueByDay(q: QueueView | null, day: (iso: string) => string): DueDay[] {
  if (!q) return [];
  const counts = new Map<string, number>();
  for (const i of [...q.groups.today, ...q.groups.new, ...q.groups.upcoming]) {
    if (!i.dueAt) continue;
    const d = day(i.dueAt);
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return [...counts].map(([date, count]) => ({ date, count }));
}

/** How many records started on each of the last `days` calendar days, oldest first. */
export function perDay(
  dates: readonly string[],
  today: string,
  day: (iso: string) => string,
  days = 14,
): number[] {
  const start = Date.parse(`${today}T12:00:00Z`) - (days - 1) * DAY;
  const keys = Array.from({ length: days }, (_, i) => new Date(start + i * DAY).toISOString().slice(0, 10));
  const counts = new Map(keys.map((k) => [k, 0]));
  for (const at of dates) {
    const d = day(at);
    if (counts.has(d)) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return keys.map((k) => counts.get(k) ?? 0);
}
