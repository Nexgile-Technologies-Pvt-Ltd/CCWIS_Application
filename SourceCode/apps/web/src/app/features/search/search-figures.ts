import type { KpiRowTile, RecentItem } from '@ccwis/design/angular';
import { shortDateTime } from '@ccwis/design/time';
import type { NotificationItem } from '../../core/api/notifications-api';
import type { SearchRow } from './search-fallback';

/** Increment 197: the result types in the order of the type filters, with the words of the strip. */
const FOUND: readonly { type: SearchRow['type']; label: string; icon: string }[] = [
  { type: 'person', label: 'People found', icon: 'person' },
  { type: 'report', label: 'Intakes found', icon: 'phone' },
  { type: 'case', label: 'Cases found', icon: 'folder_open' },
  { type: 'provider', label: 'Providers found', icon: 'groups' },
  { type: 'document', label: 'Documents found', icon: 'list' },
];

/**
 * The results on this page: the total, then each type that has at least one result.
 * Increment 256: drawn as the look kit's tinted KPI tiles (`ds-kpi-row fit`).
 */
export function foundByType(rows: readonly SearchRow[]): KpiRowTile[] {
  return [
    { key: 'all', label: 'Results on this page', value: rows.length, tone: 'info', icon: 'search' },
    ...FOUND.map((f) => ({ ...f, n: rows.filter((r) => r.type === f.type).length }))
      .filter((f) => f.n > 0)
      .map((f) => ({ key: f.type, label: f.label, value: f.n, tone: 'neutral' as const, icon: f.icon })),
  ];
}

/** Increment 256: the search rail's Recent activity, the user's three latest notifications. */
export function recentNotices(items: readonly NotificationItem[]): RecentItem[] {
  return [...items]
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
    .slice(0, 3)
    .map((n) => ({
      key: n.id,
      title: n.subject,
      detail: [n.typeLabel, n.read ? '' : 'Unread', shortDateTime(n.receivedAt)].filter(Boolean).join(' · '),
    }));
}
