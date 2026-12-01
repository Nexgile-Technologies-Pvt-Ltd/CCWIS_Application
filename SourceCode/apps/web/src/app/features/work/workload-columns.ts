import type { GridColumn, KpiRowTile } from '@ccwis/design/angular';
import type { TeamWorkload, WorkerLoad } from '../../core/api/ccwis-api';
import type { CodeLabels } from '../../shared/labels';
import { teamFigures } from '../home/home-figures';
import { activeCases, countWithBreakdown, scoreText, standardPill, standardText } from './workload-labels';

const num = (n: number) => String(n);

/** The worker column: their name, opening their workload page (increment 165). */
const workerColumn: GridColumn<WorkerLoad> = {
  key: 'w',
  label: 'Worker',
  value: (w) => w.displayName,
  link: (w) => `/app/work/workload/${w.userId}`,
};

/** The case counts per kind (increment 165; moved here for the My Team tabs). */
function countColumns(codes: CodeLabels): GridColumn<WorkerLoad>[] {
  return [
    {
      key: 'i',
      label: 'Intake reports',
      align: 'end',
      value: (w) => num(w.counts['intake'] ?? 0),
      sortValue: (w) => w.counts['intake'] ?? 0,
    },
    {
      key: 'c',
      label: 'CPS cases',
      value: (w) => countWithBreakdown(codes, w, 'investigation'),
      sortValue: (w) => w.counts['investigation'] ?? 0,
    },
    {
      key: 's',
      label: 'Service cases',
      align: 'end',
      value: (w) => num(w.counts['service-case'] ?? 0),
      sortValue: (w) => w.counts['service-case'] ?? 0,
    },
    {
      key: 'p',
      label: 'Children in out-of-home care',
      align: 'end',
      value: (w) => num(w.counts['placement'] ?? 0),
      sortValue: (w) => w.counts['placement'] ?? 0,
    },
  ];
}

/** Increment 165: the Workload tab's grid, every column of the team workload view. */
export function teamColumns(codes: CodeLabels): GridColumn<WorkerLoad>[] {
  return [
    workerColumn,
    { key: 'r', label: 'Role', value: (w) => w.roles.join(', ') || '—' },
    { key: 'u', label: 'Team', value: (w) => w.unit ?? '—', hidden: true },
    ...countColumns(codes),
    {
      key: 'o',
      label: 'Overdue',
      align: 'end',
      value: (w) => num(w.overdue),
      sortValue: (w) => w.overdue,
      pill: (w) => (w.overdue ? 'error' : null),
    },
    {
      key: 'd',
      label: 'Due soon',
      align: 'end',
      value: (w) => num(w.dueSoon),
      sortValue: (w) => w.dueSoon,
      pill: (w) => (w.dueSoon ? 'warning' : null),
    },
    {
      key: 'a',
      label: 'Pending approvals',
      align: 'end',
      value: (w) => num(w.pendingApprovals),
      sortValue: (w) => w.pendingApprovals,
    },
    { key: 'sc', label: 'Score of standard', align: 'end', value: scoreText, sortValue: (w) => w.score },
    {
      key: 'st',
      label: 'Caseload status',
      value: standardText,
      sortValue: (w) => w.percentOfStandard ?? -1,
      pill: standardPill,
    },
  ];
}

/** Mockups 2026-11-06: the Assignments tab, who carries which cases (the same counts). */
export function assignmentColumns(codes: CodeLabels): GridColumn<WorkerLoad>[] {
  return [
    workerColumn,
    { key: 'r', label: 'Role', value: (w) => w.roles.join(', ') || '—' },
    {
      key: 'ac',
      label: 'Active cases',
      align: 'end',
      value: (w) => num(activeCases(w)),
      sortValue: (w) => activeCases(w),
    },
    ...countColumns(codes),
  ];
}

/** Increment 197: the Workload tab's figures over the members shown (home-figures.ts, unit tested). */
export function workloadTiles(workers: readonly WorkerLoad[]): KpiRowTile[] {
  const f = teamFigures(workers);
  const pending = workers.reduce((n, r) => n + r.pendingApprovals, 0);
  return [
    { key: 'p', label: 'Team members', value: f.people, tone: 'info', icon: 'groups' },
    { key: 'i', label: 'Open items in all', value: f.openItems, tone: 'neutral', icon: 'folder_open' },
    {
      key: 's',
      label: 'Above the standard',
      value: f.overStandard,
      tone: f.overStandard ? 'warning' : 'success',
      icon: f.overStandard ? 'warning' : 'check_circle',
    },
    {
      key: 'o',
      label: 'Items past due',
      value: f.overdue,
      tone: f.overdue ? 'danger' : 'success',
      icon: f.overdue ? 'error' : 'check_circle',
    },
    { key: 'd', label: 'Due in the next days', value: f.dueSoon, tone: 'warning', icon: 'schedule' },
    { key: 'a', label: 'Waiting for approval', value: pending, tone: 'neutral', icon: 'verified_user' },
  ];
}

/**
 * Mockups 2026-11-06: the Team Overview's four tiles. "Due in N days" names the agency's due-soon
 * window (`dueSoonDays`), so the figure is the members' due-soon items, not an invented 7 days.
 */
export function overviewTiles(view: TeamWorkload): KpiRowTile[] {
  const f = teamFigures(view.workers);
  const days = view.dueSoonDays;
  return [
    { key: 'members', label: 'Team members', value: f.people, tone: 'info', icon: 'groups' },
    {
      key: 'active',
      label: 'Active cases',
      value: view.workers.reduce((n, w) => n + activeCases(w), 0),
      hint: 'CPS and service cases',
      tone: 'info',
      icon: 'folder_open',
    },
    {
      key: 'due',
      label: `Due in ${days} ${days === 1 ? 'day' : 'days'}`,
      value: f.dueSoon,
      hint: 'Due soon',
      tone: 'warning',
      icon: 'schedule',
    },
    {
      key: 'overdue',
      label: 'Overdue',
      value: f.overdue,
      hint: 'Past their due date',
      tone: f.overdue ? 'danger' : 'success',
      icon: f.overdue ? 'error' : 'check_circle',
    },
  ];
}
