import {
  dueInfo,
  shortDate,
  type StripItem,
  type TimelineEntry,
  type WidgetAlert,
} from '@ccwis/design/angular';

/**
 * Increment 192 (docs/design/ux-redesign-2026-11.md): the at-a-glance figures and alerts of a
 * record's right rail, derived from data the record view already returns (timers, requests,
 * participants, flags). Read-only; no server behaviour.
 */
export interface GlanceTimer {
  readonly key: string;
  readonly label: string;
  readonly dueAt: string;
  readonly overdue?: boolean;
}

export interface TimerCounts {
  readonly overdue: number;
  readonly upcoming: number;
  readonly next: GlanceTimer | null;
}

/** Overdue and upcoming timers, and the next one to fall due. */
export function timerCounts(timers: readonly GlanceTimer[], now: Date = new Date(Date.now())): TimerCounts {
  const late = (t: GlanceTimer) => t.overdue === true || Date.parse(t.dueAt) < now.getTime();
  const open = [...timers].filter((t) => !late(t)).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  return { overdue: timers.filter(late).length, upcoming: open.length, next: open[0] ?? null };
}

/** The due and overdue figures every record rail starts with. */
export function dueFigures(timers: readonly GlanceTimer[], now?: Date): StripItem[] {
  const t = timerCounts(timers, now);
  return [
    {
      key: 'overdue',
      label: 'Overdue',
      value: t.overdue,
      tone: t.overdue ? 'error' : 'success',
      icon: t.overdue ? 'error' : 'check_circle',
      hint: t.overdue ? 'Act on these first' : 'Nothing late',
    },
    {
      key: 'due',
      label: 'Due',
      value: t.upcoming,
      tone: t.upcoming ? 'warning' : 'neutral',
      icon: 'schedule',
      hint: t.next ? `next ${shortDate(t.next.dueAt)}` : 'Nothing scheduled',
    },
  ];
}

/** Overdue timers as alerts ("Response overdue · 2 d overdue"). */
export function timerAlerts(timers: readonly GlanceTimer[], now?: Date): WidgetAlert[] {
  return timers
    .map((t) => ({ t, d: dueInfo(t.dueAt, now) }))
    .filter(({ t, d }) => t.overdue === true || d?.tone === 'error')
    .map(({ t, d }) => ({
      key: `timer-${t.key}`,
      tone: 'error' as const,
      title: `${t.label.split(' · ')[0] ?? t.label} overdue`,
      detail: d?.label ?? '',
      icon: 'schedule',
    }));
}

/** The newest events of a timeline, for the rail's "Last activity" hint. */
export function lastActivity(entries: readonly TimelineEntry[]): string {
  const last = [...entries].sort((a, b) => b.at.localeCompare(a.at))[0];
  return last ? `${last.title}, ${shortDate(last.at)}` : 'No activity yet';
}
