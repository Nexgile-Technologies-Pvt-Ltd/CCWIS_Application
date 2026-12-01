import type {
  QueueFilterChip,
  QueueGroup,
  QueuePill,
  QueueRowView,
  QueueSortOption,
} from '@ccwis/design/angular';
import type { QueueItem, QueueView } from '../../core/api/ccwis-api';
import type { TaskPriority } from '../../core/ui-settings.service';
import { dueLabel } from './workspace-figures';

/**
 * Increment 252 (look rollout, home dashboards): every role's "Next up" in the kit's work queue
 * card. The chips are the queue's own groups (as the increment 84 group buttons were: All,
 * Overdue, Today, New for you, Coming up, Recently completed); the rows fall in the kit's Overdue
 * and Coming up groups (Recently completed on its chip). From `/work/queue` only.
 *
 * Mockups 2026-11-06 (approved caseworker Workspace): the queue is "My Work Queue", the first tab
 * of one card. A row also shows a priority pill (from the due date and `ui.task-priority`; the
 * tasks carry no priority of their own) and, for a case the user's lists hold, its number and
 * type; the user can sort it and filter it by kind of work.
 */
export type NextUpChip = 'all' | QueueItem['group'];

const CHIPS: readonly { key: NextUpChip; label: string; tone?: QueueFilterChip['tone'] }[] = [
  { key: 'all', label: 'All' },
  { key: 'overdue', label: 'Overdue', tone: 'danger' },
  { key: 'today', label: 'Today' },
  { key: 'new', label: 'New for you' },
  { key: 'upcoming', label: 'Coming up' },
  { key: 'done', label: 'Recently completed' },
];

const OPEN: readonly QueueItem['group'][] = ['overdue', 'today', 'new', 'upcoming'];
const DAY = 86_400_000;

export function nextUpItems(q: QueueView, chip: NextUpChip): QueueItem[] {
  if (chip !== 'all') return [...q.groups[chip]];
  return OPEN.flatMap((g) => q.groups[g]);
}

export function nextUpChips(q: QueueView): QueueFilterChip[] {
  return CHIPS.map((c) => ({
    key: c.key,
    label: c.label,
    count: nextUpItems(q, c.key).length,
    ...(c.tone ? { tone: c.tone } : {}),
  }));
}

/** Mockups 2026-11-06: the chips, without "New for you" when nothing is new. */
export function workQueueChips(q: QueueView): QueueFilterChip[] {
  return nextUpChips(q).filter((c) => c.key !== 'new' || c.count > 0);
}

/** Overdue first, then the rest by due date (no due date last). */
export function sortByDue(items: readonly QueueItem[]): QueueItem[] {
  const due = (i: QueueItem) => (i.dueAt ? Date.parse(i.dueAt) : Number.MAX_SAFE_INTEGER);
  const rank = (i: QueueItem) => (i.group === 'overdue' ? 0 : 1);
  return [...items].sort((a, b) => rank(a) - rank(b) || due(a) - due(b));
}

export const NEXT_UP_GROUPS: readonly QueueGroup<QueueItem>[] = [
  { key: 'overdue', label: 'Overdue', tone: 'danger', icon: 'warning', match: (i) => i.group === 'overdue' },
  {
    key: 'coming',
    label: 'Coming up',
    tone: 'info',
    icon: 'schedule',
    match: (i) => i.group !== 'overdue' && i.group !== 'done',
  },
  {
    key: 'done',
    label: 'Recently completed',
    tone: 'success',
    icon: 'check_circle',
    match: (i) => i.group === 'done',
  },
];

// ---- Mockups 2026-11-06: priority, sorting and the kind filter ----

export type Priority = 'high' | 'medium' | 'low';
const PRIORITY_WORDS: Record<Priority, string> = { high: 'High', medium: 'Medium', low: 'Low' };
const PRIORITY_TONE: Record<Priority, QueuePill['tone']> = {
  high: 'danger',
  medium: 'warning',
  low: 'success',
};
const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

/**
 * A row's priority from the days until its due date and the thresholds of `ui.task-priority`.
 * Done work and work without a due date have none.
 */
export function priorityOf(i: QueueItem, now: number, t: TaskPriority): Priority | null {
  if (i.group === 'done' || !i.dueAt) return null;
  const days = (Date.parse(i.dueAt) - now) / DAY;
  if (days < t.highBelowDays) return 'high';
  return days <= t.mediumWithinDays ? 'medium' : 'low';
}

export const WORK_SORTS: readonly QueueSortOption[] = [
  { value: 'due', label: 'Due date (earliest)' },
  { value: 'due-late', label: 'Due date (latest)' },
  { value: 'priority', label: 'Priority (highest first)' },
  { value: 'title', label: 'Title (A to Z)' },
];

export function sortWork(
  items: readonly QueueItem[],
  sort: string,
  now: number,
  t: TaskPriority,
): QueueItem[] {
  const byDue = sortByDue(items);
  if (sort === 'due-late') return byDue.reverse();
  if (sort === 'title') return [...items].sort((a, b) => a.title.localeCompare(b.title));
  if (sort === 'priority') {
    const rank = (i: QueueItem) => {
      const p = priorityOf(i, now, t);
      return p ? PRIORITY_RANK[p] : 3;
    };
    return byDue.sort((a, b) => rank(a) - rank(b));
  }
  return byDue;
}

/** The kinds of work the Filters panel offers (the queue item's own `kind`). */
export type WorkKind = 'all' | QueueItem['kind'];
export const WORK_KINDS: readonly { value: WorkKind; label: string }[] = [
  { value: 'all', label: 'All work' },
  { value: 'timer', label: 'Tasks with a due date' },
  { value: 'approval', label: 'Approvals waiting for you' },
];

export interface RowOptions {
  /** The priority thresholds; none draws no priority pill (as before). */
  readonly priority?: TaskPriority;
  /** The second line for a row whose own detail is empty (its case number and type). */
  readonly describe?: (i: QueueItem) => string | null;
}

/** How a queue item reads: the task, its detail, a due or state pill and Open / Review / View. */
export function nextUpView(i: QueueItem, now: number, opts: RowOptions = {}): QueueRowView {
  const done = i.group === 'done';
  const due = done ? null : dueLabel(i.dueAt, now);
  const overdue = i.group === 'overdue';
  const pill: QueuePill = done
    ? { label: 'Done', tone: 'success' }
    : i.kind === 'approval'
      ? { label: overdue ? 'Overdue' : 'Awaiting you', tone: overdue ? 'danger' : 'info' }
      : due
        ? { label: due, tone: overdue ? 'danger' : 'warning' }
        : { label: 'New', tone: 'info' };
  const p = opts.priority ? priorityOf(i, now, opts.priority) : null;
  const pills: QueuePill[] = p
    ? [{ label: PRIORITY_WORDS[p], tone: PRIORITY_TONE[p], hint: 'Priority:' }, pill]
    : [pill];
  const detail = i.detail || (opts.describe?.(i) ?? '');
  return {
    key: i.id,
    title: i.title,
    detail,
    pills,
    open: { label: i.kind === 'approval' ? 'Review' : done ? 'View' : 'Open', link: i.link, name: i.title },
  };
}
