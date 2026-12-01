import type { DonutSlice, KpiRowTile, PriorityAlert, RecentItem } from '@ccwis/design/angular';

/**
 * Increment 259 (look kit rollout): what one program tab of the IV-E dashboard tells the page's
 * rail, from the rows the tab loaded: the donut by status, the priority alerts (each opens the first
 * record it counts) and the latest items. Counts and words only.
 */
export interface ListGlance {
  /** The KPI row over the tab; empty when the tab draws its own. */
  readonly figures: readonly KpiRowTile[];
  readonly donutLabel: string;
  readonly unit: string;
  readonly slices: readonly DonutSlice[];
  readonly alerts: readonly PriorityAlert[];
  readonly recent: readonly RecentItem[];
}

/** An alert over the matching rows that opens the first of them; none when nothing matches. */
export function openFirst<T>(
  rows: readonly T[],
  when: (r: T) => boolean,
  key: string,
  title: string,
  detail: (n: number) => string,
  link: (r: T) => readonly unknown[],
): PriorityAlert[] {
  const hit = rows.filter(when);
  return hit[0] ? [{ key, title, detail: detail(hit.length), link: link(hit[0]) }] : [];
}

/** The tone of an IV-E workflow status pill. */
export function iveTone(status: string): 'info' | 'success' | 'warning' | 'error' | 'neutral' {
  switch (status) {
    case 'approved':
      return 'success';
    case 'submitted':
    case 'review':
    case 'to-be-assigned':
      return 'warning';
    case 'returned':
    case 'rejected':
      return 'error';
    case 'in-progress':
      return 'info';
    default:
      return 'neutral';
  }
}
