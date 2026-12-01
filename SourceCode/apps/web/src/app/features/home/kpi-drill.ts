import { type GridColumn, shortDateTime } from '@ccwis/design/angular';
import type {
  ApprovalRow,
  CaseRow,
  IveRow,
  PaymentRunRow,
  QueueItem,
  ReportRow,
  ServiceCaseRow,
  ValidationRow,
  WorkerLoad,
} from '../../core/api/ccwis-api';
import { statusOf } from '../../shared/labels';
import type { IcpcLite, QaReviewLite } from './role-extras';

/** The workspace tiles that show their records below (increment 81; role tiles increment 252). */
export type KpiKey =
  'overdue' | 'today' | 'approvals' | 'submitted' | 'screening' | 'cases' | 'intakes' | RoleKpiKey;

/** One record behind a tile, in the shared grid. */
export interface DrillRow {
  readonly item: string;
  readonly detail: string;
  /** ISO instant, or '' when there is none. */
  readonly due: string;
  readonly status: string;
  readonly link: string;
}

export const KPI_TITLES: Record<KpiKey, string> = {
  overdue: 'Overdue items',
  today: 'Due today',
  approvals: 'Awaiting your approval',
  submitted: 'Waiting for your supervisor',
  screening: 'Reports waiting for screening',
  cases: 'My caseload',
  intakes: 'My intakes',
  team: 'Over the caseload standard',
  'ive-mine': 'My open determinations',
  'ive-unassigned': 'Determinations to assign',
  'runs-approve': 'Payment runs to approve',
  exceptions: 'Validation exceptions',
  'qa-mine': 'My open reviews',
  'icpc-review': 'ICPC requests to review',
  appeals: 'My open appeals',
};

/**
 * Increment 252 (home dashboards): the role tiles, whose records come from the lists the Workspace
 * already read (role-extras.ts); nothing is fetched again.
 */
export type RoleKpiKey =
  | 'team'
  | 'ive-mine'
  | 'ive-unassigned'
  | 'runs-approve'
  | 'exceptions'
  | 'qa-mine'
  | 'icpc-review'
  | 'appeals';

export const DRILL_COLUMNS: GridColumn<DrillRow>[] = [
  { key: 'item', label: 'Item', value: (r) => r.item, link: (r) => r.link },
  { key: 'detail', label: 'Detail', value: (r) => r.detail },
  {
    key: 'due',
    label: 'Due or received',
    value: (r) => (r.due ? shortDateTime(r.due) : '—'),
    sortValue: (r) => r.due,
  },
  { key: 'status', label: 'Status', value: (r) => r.status },
];

export const fromQueue = (items: readonly QueueItem[], status: string): DrillRow[] =>
  items.map((i) => ({ item: i.title, detail: i.detail, due: i.dueAt ?? '', status, link: i.link }));

export const fromApprovals = (rows: readonly ApprovalRow[]): DrillRow[] =>
  rows.map((a) => ({
    item: a.title,
    detail: a.summary,
    due: a.dueAt ?? a.submittedAt,
    status: 'Waiting for approval',
    link: a.link,
  }));

export const fromReports = (rows: readonly ReportRow[]): DrillRow[] =>
  rows.map((r) => ({
    item: r.reportNumber,
    detail: `From ${r.screener}`,
    due: r.receivedAt,
    status: statusOf(r.status).label,
    link: `/app/intake/reports/${r.id}`,
  }));

export const fromCases = (rows: readonly CaseRow[]): DrillRow[] =>
  rows.map((c) => ({
    item: c.focus || c.caseNumber,
    detail: `${c.caseNumber} · ${c.caseLabel}`,
    due: c.nextDue?.dueAt ?? '',
    status: statusOf(c.status).label,
    link: `/app/investigation/cases/${c.id}`,
  }));

/** Increment 127: service cases are part of the worker's caseload. */
export const fromServiceCases = (rows: readonly ServiceCaseRow[]): DrillRow[] =>
  rows.map((c) => ({
    item: c.focus || c.caseNumber,
    detail: `${c.caseNumber} · Service case`,
    due: c.nextDue?.dueAt ?? '',
    status: statusOf(c.status).label,
    link: `/app/casework/cases/${c.id}`,
  }));

type Words = (status: string) => string;

export const fromWorkers = (rows: readonly WorkerLoad[]): DrillRow[] =>
  rows.map((w) => ({
    item: w.displayName,
    detail: `${w.openItems} open · ${w.overdue} past due`,
    due: '',
    status: w.statusLabel,
    link: `/app/work/workload/${w.userId}`,
  }));

export const fromIve = (rows: readonly IveRow[], words: Words): DrillRow[] =>
  rows.map((r) => ({
    item: r.caseNumber,
    detail: r.specialist ? `Specialist ${r.specialist.name}` : 'No specialist yet',
    due: r.createdAt,
    status: words(r.status),
    link: `/app/eligibility/determinations/${r.id}`,
  }));

export const fromRuns = (rows: readonly PaymentRunRow[], words: Words): DrillRow[] =>
  rows.map((r) => ({
    item: `Run for ${r.periodMonth.slice(0, 7)}`,
    detail: `${r.paymentCount} ${r.paymentCount === 1 ? 'payment' : 'payments'}`,
    due: r.createdAt,
    status: words(r.status),
    link: `/app/finance/runs/${r.id}`,
  }));

export const fromValidations = (rows: readonly ValidationRow[]): DrillRow[] =>
  rows.map((v) => ({
    item: v.caseNumber,
    detail: v.exceptions.map((e) => e.message).join('; ') || v.providerName,
    due: '',
    status: 'Exception',
    link: '/app/finance',
  }));

export const fromQa = (rows: readonly QaReviewLite[], words: Words): DrillRow[] =>
  rows.map((r) => ({
    item: r.caseNumber,
    detail: r.cycleName,
    due: r.assignedAt ?? '',
    status: words(r.status),
    link: `/app/reporting/qa/reviews/${r.id}`,
  }));

export const fromIcpc = (rows: readonly IcpcLite[], words: Words): DrillRow[] =>
  rows.map((r) => ({
    item: r.requestNumber,
    detail: r.receivingState,
    due: r.sentAt ?? '',
    status: words(r.status),
    link: '/app/icpc',
  }));
