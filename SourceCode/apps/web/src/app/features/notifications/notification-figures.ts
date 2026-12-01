import type { DonutSlice, KpiRowTile, PriorityAlert } from '@ccwis/design/angular';
import type {
  NotificationItem,
  NotificationPage,
  NotificationPreferences,
} from '../../core/api/notifications-api';
import { dueWithin, plural } from '../../shared/list-figures';

type StripItem = KpiRowTile;

/** Increment 256: the priorities, most pressing first, with their words and tones. */
const PRIORITIES: readonly { key: NotificationItem['priority']; label: string; tone: DonutSlice['tone'] }[] =
  [
    { key: 'urgent', label: 'Urgent', tone: 'error' },
    { key: 'high', label: 'High', tone: 'warning' },
    { key: 'normal', label: 'Normal', tone: 'info' },
    { key: 'low', label: 'Low', tone: 'neutral' },
  ];

/** Increment 256: the notifications on the page by priority (the rail's donut); none are left out. */
export function byPriority(items: readonly NotificationItem[]): DonutSlice[] {
  return PRIORITIES.map((p) => ({ ...p, count: items.filter((n) => n.priority === p.key).length })).filter(
    (s) => s.count > 0,
  );
}

/**
 * Increment 256: the rail's priority alert, the urgent or high notifications on the page not yet
 * read. It has no link: choosing it shows the unread notifications in place.
 */
export function unreadUrgent(items: readonly NotificationItem[]): PriorityAlert[] {
  const n = items.filter((i) => !i.read && (i.priority === 'urgent' || i.priority === 'high')).length;
  return n
    ? [
        {
          key: 'unread-urgent',
          title: 'Urgent notifications not read',
          detail: `${plural(n, 'urgent or high notification')} on this page ${n === 1 ? 'is' : 'are'} not read.`,
        },
      ]
    : [];
}

/** Increment 256: e-mail choices of the saved preferences (the preferences rail donut). */
export function byEmail(p: NotificationPreferences | null): DonutSlice[] {
  const types = p?.types ?? [];
  return [
    { key: 'immediate', label: 'Immediately', tone: 'info' as const },
    { key: 'daily', label: 'Daily digest', tone: 'success' as const },
    { key: 'off', label: 'Off', tone: 'neutral' as const },
  ]
    .map((c) => ({ ...c, count: types.filter((t) => t.email === c.key).length }))
    .filter((c) => c.count > 0);
}

/**
 * Increment 197 (UX rollout): the inbox and preference figures. The unread and total counts are the
 * server's (the whole inbox view); urgency and due dates are counted on the page shown, and the
 * labels say so.
 */
export function inboxGlance(page: NotificationPage | null, now: number): StripItem[] {
  const items = page?.items ?? [];
  const urgent = items.filter((n) => n.priority === 'urgent' || n.priority === 'high').length;
  const unread = page?.unread ?? 0;
  return [
    {
      key: 'u',
      label: 'Not yet read',
      value: unread,
      tone: unread ? 'info' : 'success',
      icon: unread ? 'notifications_active' : 'check_circle',
    },
    { key: 't', label: 'In this view', value: page?.total ?? 0, icon: 'notifications' },
    {
      key: 'h',
      label: 'Urgent or high, this page',
      value: urgent,
      tone: urgent ? 'warning' : 'neutral',
      icon: 'priority_high',
    },
    {
      key: 'd',
      label: 'Due within 7 days, this page',
      value: dueWithin(items, (n) => n.dueAt, now, 7),
      tone: 'neutral',
      icon: 'event',
    },
  ];
}

/** What the saved preferences add up to: in-app, e-mail and required types. */
export function preferenceGlance(p: NotificationPreferences | null): StripItem[] {
  const types = p?.types ?? [];
  return [
    {
      key: 'a',
      label: 'Shown in the app',
      value: types.filter((t) => t.inApp).length,
      icon: 'notifications',
    },
    { key: 'e', label: 'Sent by e-mail', value: types.filter((t) => t.email !== 'off').length, icon: 'mail' },
    {
      key: 'r',
      label: 'Required by your agency',
      value: types.filter((t) => t.mandatory).length,
      tone: 'info',
      icon: 'lock',
    },
  ];
}
