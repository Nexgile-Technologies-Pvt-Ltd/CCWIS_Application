/**
 * Increment 197 (UX rollout, docs/design/ux-redesign-2026-11.md "Lists"): the at-a-glance figures
 * over a list, from the rows the list already shows. Pure functions, so the counts are unit tested.
 */
const DAY = 86_400_000;

type When = string | null | undefined;

/** Rows whose date falls from now up to `days` days ahead (not yet past). */
export function dueWithin<T>(rows: readonly T[], at: (r: T) => When, now: number, days: number): number {
  const end = now + days * DAY;
  return rows.filter((r) => {
    const v = at(r);
    if (!v) return false;
    const t = Date.parse(v);
    return t >= now && t <= end;
  }).length;
}

/** Rows whose date is past. */
export function pastDue<T>(rows: readonly T[], at: (r: T) => When, now: number): number {
  return rows.filter((r) => {
    const v = at(r);
    return Boolean(v && Date.parse(v) < now);
  }).length;
}

/** Rows whose date falls in the last `days` days (today included). */
export function inLastDays<T>(rows: readonly T[], at: (r: T) => When, now: number, days: number): number {
  const start = now - days * DAY;
  return rows.filter((r) => {
    const v = at(r);
    if (!v) return false;
    const t = Date.parse(v);
    return t >= start && t <= now;
  }).length;
}

/** "3 reports" / "1 report". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Increment 224 (intake redesign): one slice of a list's donut by status. */
export interface StatusSlice {
  readonly key: string;
  readonly label: string;
  readonly count: number;
}

/** A donut's slices: rows by status label, largest first; empty statuses are left out. */
export function byStatus<T>(rows: readonly T[], label: (r: T) => string): StatusSlice[] {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(label(r), (counts.get(label(r)) ?? 0) + 1);
  return [...counts]
    .map(([l, count]) => ({ key: l, label: l, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
