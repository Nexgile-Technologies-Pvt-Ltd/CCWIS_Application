import type { QueueItem, QueueView, ReportRow } from '../../core/api/ccwis-api';

/**
 * Increment 224 (intake redesign, docs/design/intake-mockups-2026-11-05.md, screen 1): the figures of
 * the intake worker's Workspace, from data the workspace already loads (`/work/queue` and
 * `/intake/reports?scope=mine`). Pure functions, so every count is unit tested; nothing is invented.
 */
const DAY = 86_400_000;

/** Increment 251: the greeting and first name are the look kit's (one copy for every module). */
export { firstName, greetingFor } from '@ccwis/design/look';

/** The open items of the queue (everything but recently completed). */
export function openItems(q: QueueView | null): QueueItem[] {
  if (!q) return [];
  return [...q.groups.overdue, ...q.groups.today, ...q.groups.new, ...q.groups.upcoming];
}

export type QueueChip = 'all' | 'overdue' | 'soon' | 'done';

/**
 * The rows of one filter chip: All, Overdue, Due soon (open, not overdue), Recently completed.
 * CPS-032 (client defects 2026-11): All is everything, the recently completed work too (a submitted
 * intake is listed under All, not only under Recently completed).
 */
export function chipItems(q: QueueView | null, chip: QueueChip): QueueItem[] {
  if (!q) return [];
  switch (chip) {
    case 'overdue':
      return [...q.groups.overdue];
    case 'soon':
      return [...q.groups.today, ...q.groups.new, ...q.groups.upcoming];
    case 'done':
      return [...q.groups.done];
    default:
      return [...openItems(q), ...q.groups.done];
  }
}

export interface Workload {
  readonly overdue: number;
  /** Open, not overdue, due within `soonDays` days. */
  readonly dueSoon: number;
  /** Open, due later or with no due date. */
  readonly onTrack: number;
  readonly total: number;
}

/** Workload Summary: open items as Overdue / Due soon / On track. */
export function workload(q: QueueView | null, now: number, soonDays = 2): Workload {
  const open = openItems(q);
  const end = now + soonDays * DAY;
  let overdue = 0;
  let dueSoon = 0;
  for (const i of open) {
    const t = i.dueAt ? Date.parse(i.dueAt) : NaN;
    if (i.group === 'overdue' || (!Number.isNaN(t) && t < now)) overdue++;
    else if (!Number.isNaN(t) && t <= end) dueSoon++;
  }
  return { overdue, dueSoon, onTrack: open.length - overdue - dueSoon, total: open.length };
}

/** A whole-number share, e.g. 58 for 7 of 12; 0 when there is nothing. */
export const percent = (n: number, total: number): number => (total ? Math.round((n / total) * 100) : 0);

export interface WeekDay {
  /** yyyy-mm-dd (agency calendar). */
  readonly date: string;
  readonly count: number;
  readonly today: boolean;
}

/** Monday of the week holding `date` (yyyy-mm-dd), moved by `weeks`. */
export function weekStart(date: string, weeks = 0): string {
  const d = new Date(`${date}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday 0
  return new Date(d.getTime() - dow * DAY + weeks * 7 * DAY).toISOString().slice(0, 10);
}

/** My Week at a Glance: Monday to Friday with the open items due each day. */
export function weekAtGlance(
  q: QueueView | null,
  monday: string,
  today: string,
  day: (iso: string) => string,
): WeekDay[] {
  const counts = new Map<string, number>();
  for (const i of openItems(q)) {
    if (!i.dueAt) continue;
    const d = day(i.dueAt);
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  const start = Date.parse(`${monday}T12:00:00Z`);
  return Array.from({ length: 5 }, (_, n) => {
    const date = new Date(start + n * DAY).toISOString().slice(0, 10);
    return { date, count: counts.get(date) ?? 0, today: date === today };
  });
}

/** Whole days between now and a due date: negative when overdue. */
export function daysFrom(dueAt: string, now: number): number {
  return Math.round((Date.parse(dueAt) - now) / DAY);
}

/** The due pill: "3 days overdue", "Due today", "Due in 2 days"; null without a due date. */
export function dueLabel(dueAt: string | null, now: number): string | null {
  if (!dueAt) return null;
  const ms = Date.parse(dueAt) - now;
  if (ms < 0) {
    const d = Math.max(1, Math.floor(-ms / DAY));
    return `${d} ${d === 1 ? 'day' : 'days'} overdue`;
  }
  const d = Math.floor(ms / DAY);
  return d === 0 ? 'Due today' : `Due in ${d} ${d === 1 ? 'day' : 'days'}`;
}

/** The report a queue item points at, when it is one of the user's own reports. */
export function reportOf(item: QueueItem, reports: readonly ReportRow[]): ReportRow | null {
  const m = /^\/app\/intake\/reports\/([^/?#]+)/.exec(item.link);
  return m ? (reports.find((r) => r.id === m[1]) ?? null) : null;
}

export type QueueSort = 'due-asc' | 'due-desc' | 'title';

export function sortItems(items: readonly QueueItem[], sort: QueueSort): QueueItem[] {
  const due = (i: QueueItem) => (i.dueAt ? Date.parse(i.dueAt) : Number.MAX_SAFE_INTEGER);
  return [...items].sort((a, b) =>
    sort === 'title'
      ? a.title.localeCompare(b.title)
      : sort === 'due-desc'
        ? due(b) - due(a)
        : due(a) - due(b),
  );
}
