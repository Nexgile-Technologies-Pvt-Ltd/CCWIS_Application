import type { DonutSlice, KpiRowTile, PriorityAlert, RecentItem, Tone } from '@ccwis/design/angular';
import { shortDateTime } from '@ccwis/design/time';
import { byStatus, plural } from '../../shared/list-figures';
import type { ChangePackage } from './change-packages/change-packages.api';
import { STATUS } from './change-packages/package-status';
import type { AdapterRow } from './interfaces/interfaces.api';
import type { StaffMember } from './org-units/org-units.api';

/**
 * Increment 260 (look kit rollout, administration): the figures, donuts, alerts and recent items
 * of the administration pages, from the lists those pages already load (change packages, staff,
 * interfaces). Pure functions (unit tested). A list the user may not read, or that failed, is
 * `null` and draws nothing (never zero).
 */

const PACKAGES = '/app/admin/change-packages';
const HEALTH_TONE: Record<AdapterRow['health'], Tone> = {
  Healthy: 'success',
  Degraded: 'warning',
  Failed: 'error',
  Disabled: 'neutral',
};

/** The tone of an interface's health pill. */
export const healthTone = (h: AdapterRow['health']): Tone => HEALTH_TONE[h] ?? 'neutral';

/** Interfaces that are degraded or failed. */
const attention = (a: readonly AdapterRow[]) =>
  a.filter((r) => r.health === 'Degraded' || r.health === 'Failed');
const failedMessages = (a: readonly AdapterRow[]) => a.reduce((n, r) => n + r.counts.deadLettered, 0);

/** The lists the administration home reads, each null when not permitted or not loaded. */
export interface AdminLists {
  readonly packages: readonly ChangePackage[] | null;
  readonly staff: readonly StaffMember[] | null;
  readonly adapters: readonly AdapterRow[] | null;
}

/** The administration home's KPI tiles: one or two per list the user may read. */
export function adminTiles(l: AdminLists): KpiRowTile[] {
  const tiles: KpiRowTile[] = [];
  if (l.packages) {
    const waiting = l.packages.filter((p) => p.status === 'submitted').length;
    tiles.push({
      key: 'pkg',
      label: 'Changes waiting for approval',
      value: waiting,
      tone: waiting ? 'warning' : 'neutral',
      icon: 'hourglass_empty',
    });
  }
  if (l.staff) {
    const none = l.staff.filter((s) => !s.homeUnitId).length;
    tiles.push({
      key: 'staff',
      label: 'Staff without a team',
      value: none,
      tone: none ? 'warning' : 'success',
      icon: none ? 'warning' : 'check_circle',
    });
  }
  if (l.adapters) {
    const att = attention(l.adapters).length;
    const failed = failedMessages(l.adapters);
    tiles.push(
      {
        key: 'ifc',
        label: 'Interfaces needing attention',
        value: att,
        tone: att ? 'danger' : 'success',
        icon: att ? 'error' : 'check_circle',
      },
      {
        key: 'msg',
        label: 'Messages that failed',
        value: failed,
        tone: failed ? 'warning' : 'neutral',
        icon: 'warning',
      },
    );
  }
  return tiles;
}

/** The administration home's priority alerts, each opening the page to act on. */
export function adminAlerts(l: AdminLists): PriorityAlert[] {
  const out: PriorityAlert[] = [];
  const waiting = l.packages?.filter((p) => p.status === 'submitted') ?? [];
  if (waiting.length)
    out.push({
      key: 'pkg',
      title: 'Changes waiting for approval',
      detail: `${plural(waiting.length, 'package')} waiting for a second administrator.`,
      link: waiting.length === 1 ? [PACKAGES, waiting[0]!.id] : PACKAGES,
    });
  const att = l.adapters ? attention(l.adapters) : [];
  if (att.length)
    out.push({
      key: 'ifc',
      title: 'Partner exchanges needing attention',
      detail: `${att.length} degraded or failed.`,
      link: '/app/admin/interfaces',
    });
  const none = l.staff?.filter((s) => !s.homeUnitId).length ?? 0;
  if (none)
    out.push({
      key: 'staff',
      title: 'Staff without a team',
      detail: `${plural(none, 'staff member')} to put in a team.`,
      link: '/app/admin/org-units',
    });
  return out;
}

/** Recent interface activity: the three interfaces that ran last. */
export function interfaceRecent(a: readonly AdapterRow[]): RecentItem[] {
  return a
    .filter((r) => r.lastActivityAt)
    .sort((x, y) => (y.lastActivityAt ?? '').localeCompare(x.lastActivityAt ?? ''))
    .slice(0, 3)
    .map((r) => ({
      key: r.id,
      title: r.name,
      link: '/app/admin/interfaces',
      detail: `${r.health} · last run ${shortDateTime(r.lastActivityAt)}`,
    }));
}

/** The change package list's KPI row: all, drafts, waiting, returned, live. */
export function packageTiles(p: readonly ChangePackage[]): KpiRowTile[] {
  const n = (s: ChangePackage['status']) => p.filter((r) => r.status === s).length;
  return [
    { key: 'all', label: 'Packages', value: p.length, tone: 'neutral', icon: 'settings' },
    { key: 'draft', label: 'Drafts', value: n('draft'), tone: 'neutral', icon: 'edit' },
    {
      key: 'wait',
      label: 'Waiting for approval',
      value: n('submitted'),
      tone: n('submitted') ? 'warning' : 'neutral',
      icon: 'hourglass_empty',
    },
    {
      key: 'ret',
      label: 'Returned to author',
      value: n('returned'),
      tone: n('returned') ? 'warning' : 'neutral',
      icon: 'undo',
    },
    { key: 'live', label: 'Live', value: n('promoted'), tone: 'success', icon: 'check_circle' },
  ];
}

/** The change package list's alerts: waiting for approval, returned, approved but not live. */
export function packageAlerts(p: readonly ChangePackage[]): PriorityAlert[] {
  const kinds: [ChangePackage['status'], string, string][] = [
    ['submitted', 'Waiting for approval', 'waiting for a second administrator'],
    ['returned', 'Returned to the author', 'to change and submit again'],
    ['approved', 'Approved, not yet live', 'to make live'],
  ];
  return kinds.flatMap(([status, title, what]) => {
    const rows = p.filter((r) => r.status === status);
    return rows.length
      ? [
          {
            key: status,
            title,
            detail: `${plural(rows.length, 'package')} ${what}.`,
            link: [PACKAGES, rows[0]!.id],
          },
        ]
      : [];
  });
}

/** Change packages by status, for the donut (the status words and tone of the list). */
export function packageSlices(p: readonly ChangePackage[]): DonutSlice[] {
  return byStatus(p, (r) => r.status).map((s) => {
    const st = STATUS[s.key as ChangePackage['status']] ?? { label: s.key, tone: 'neutral' as Tone };
    return { key: s.key, label: st.label, count: s.count, tone: st.tone };
  });
}

/** Interfaces by health, for the donut. */
export function healthSlices(a: readonly AdapterRow[]): DonutSlice[] {
  return byStatus(a, (r) => r.health).map((s) => ({
    key: s.key,
    label: s.label,
    count: s.count,
    tone: healthTone(s.key as AdapterRow['health']),
  }));
}

/** Interface alerts on the interfaces page: degraded or failed interfaces, failed messages. */
export function interfaceAlerts(a: readonly AdapterRow[]): PriorityAlert[] {
  const att = attention(a);
  const failed = failedMessages(a);
  return [
    ...att.map((r) => ({
      key: `ifc-${r.id}`,
      title: `${r.name}: ${r.health.toLowerCase()}`,
      detail: `${plural(r.counts.deadLettered, 'message')} failed, ${r.counts.retrying} retrying.`,
    })),
    ...(failed && !att.length
      ? [
          {
            key: 'msg',
            title: 'Messages that failed',
            detail: `${plural(failed, 'message')} to look at in the exchange log.`,
          },
        ]
      : []),
  ];
}
