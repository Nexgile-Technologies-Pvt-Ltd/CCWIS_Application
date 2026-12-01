import type { KpiRowTile } from '@ccwis/design/angular';
import type { CaseRow } from '../../core/api/ccwis-api';
import { dueWithin, inLastDays } from '../../shared/list-figures';

/**
 * The CPS case list's figures and the latest event of a case (increment 253, the look kit rollout;
 * pure, so they are unit tested). Every figure counts the rows the list shows.
 */

/** Increment 197: figures over the cases shown (the next step, new cases, cases with no worker). */
export function caseFigures(rows: readonly CaseRow[], now: number): KpiRowTile[] {
  const noWorker = rows.filter((r) => !r.worker).length;
  return [
    {
      key: 'soon',
      label: 'Next step within 7 days',
      value: dueWithin(rows, (r) => r.nextDue?.dueAt, now, 7),
      tone: 'warning',
      icon: 'schedule',
    },
    {
      key: 'new',
      label: 'Started in the last 30 days',
      value: inLastDays(rows, (r) => r.startedAt, now, 30),
      tone: 'info',
      icon: 'event',
    },
    {
      key: 'nw',
      label: 'No worker yet',
      value: noWorker,
      tone: noWorker ? 'warning' : 'neutral',
      icon: 'person',
    },
  ];
}

/** The latest dated event of a case (completed, accepted, started), for Recent activity. */
export function latestEvent(r: CaseRow): { what: string; at: string } {
  if (r.completedAt) return { what: 'Completed', at: r.completedAt };
  if (r.acceptedAt) return { what: 'Accepted', at: r.acceptedAt };
  return { what: 'Started', at: r.startedAt };
}
