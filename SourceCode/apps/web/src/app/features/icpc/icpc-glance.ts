import type { DonutSlice, KpiRowTile, PriorityAlert, RecentItem } from '@ccwis/design/angular';
import { ICPC_STATUS, type IcpcRequestView } from './icpc-types';

/**
 * Increment 258 (look kit rollout): the ICPC requests page figures, rail and request header facts,
 * from the requests the compact administrator's list already loads. Framework-free so unit tests
 * check it. Nothing is estimated: every figure is a count of the loaded requests.
 */

type Tone = DonutSlice['tone'];

/** The tone of each request status (as the status tiles of increment 83 colour them). */
export const ICPC_TONE: Readonly<Record<string, Tone>> = {
  draft: 'neutral',
  'under-review': 'warning',
  sent: 'info',
  approved: 'success',
  denied: 'error',
  closed: 'neutral',
};

const count = (rows: readonly IcpcRequestView[], test: (r: IcpcRequestView) => boolean) =>
  rows.filter(test).length;
const open = (r: IcpcRequestView) => r.status !== 'closed';

/** The KPI row over the outgoing requests. */
export function icpcKpis(rows: readonly IcpcRequestView[]): KpiRowTile[] {
  return [
    {
      key: 'review',
      label: 'Waiting for your review',
      value: count(rows, (r) => r.status === 'under-review'),
      hint: 'Approve or return in Approvals',
      tone: 'warning',
      icon: 'hourglass_empty',
    },
    {
      key: 'sent',
      label: 'With the receiving state',
      value: count(rows, (r) => r.status === 'sent'),
      hint: 'Waiting for its decision',
      tone: 'info',
      icon: 'send',
    },
    {
      key: 'priority',
      label: 'Priority (Regulation 7)',
      value: count(rows, (r) => r.priority && open(r)),
      hint: 'Open priority requests',
      tone: 'danger',
      icon: 'priority_high',
    },
    {
      key: 'decided',
      label: 'Decided',
      value: count(rows, (r) => r.status === 'approved' || r.status === 'denied'),
      hint: 'Approved or denied',
      tone: 'success',
      icon: 'check_circle',
    },
  ];
}

/** The donut: the requests by status, in the order of the statuses. */
export function icpcByStatus(rows: readonly IcpcRequestView[]): DonutSlice[] {
  return Object.keys(ICPC_STATUS)
    .map((key) => ({
      key,
      label: ICPC_STATUS[key] ?? key,
      count: count(rows, (r) => r.status === key),
      tone: ICPC_TONE[key] ?? 'neutral',
    }))
    .filter((s) => s.count > 0);
}

/**
 * Priority alerts: requests waiting for review (to Approvals); priority requests (Regulation 7) not
 * yet sent to the receiving state (to the first one's card on this page).
 */
export function icpcAlerts(rows: readonly IcpcRequestView[]): PriorityAlert[] {
  const waiting = count(rows, (r) => r.status === 'under-review');
  const unsent = rows.filter((r) => r.priority && (r.status === 'draft' || r.status === 'under-review'));
  const priority = unsent.length;
  const words = (n: number) => (n === 1 ? '1 request' : `${n} requests`);
  return [
    ...(waiting
      ? [
          {
            key: 'review',
            title: 'Waiting for your review',
            detail: `${words(waiting)} to approve for sending or return.`,
            link: '/app/work/approvals',
          },
        ]
      : []),
    ...(priority
      ? [
          {
            key: 'priority',
            title: 'Priority placement not yet sent',
            detail: `${words(priority)} under Regulation 7 not yet with the receiving state.`,
            link: '/app/icpc',
            fragment: `ir-${unsent[0]?.id ?? ''}`,
          },
        ]
      : []),
  ];
}

/** Recent activity: the latest sends and communications, newest first (five at most). */
export function icpcRecent(
  rows: readonly IcpcRequestView[],
  date: (iso: string) => string,
  state: (code: string) => string,
): RecentItem[] {
  const events = rows.flatMap((r) => [
    ...(r.sentAt
      ? [
          {
            at: r.sentAt,
            key: `${r.id}-sent`,
            title: r.requestNumber,
            detail: `Sent to ${state(r.receivingState)}`,
          },
        ]
      : []),
    ...r.communications.map((c, i) => ({
      at: c.at,
      key: `${r.id}-c${i}`,
      title: r.requestNumber,
      detail:
        c.direction === 'sent'
          ? `Message to ${state(r.receivingState)}`
          : `Message from ${state(r.receivingState)}`,
    })),
  ]);
  return events
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 5)
    .map((e) => ({ key: e.key, title: e.title, detail: `${e.detail} • ${date(e.at)}`, icon: 'forum' }));
}
