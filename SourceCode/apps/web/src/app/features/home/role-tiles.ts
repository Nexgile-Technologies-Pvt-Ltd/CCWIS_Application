import type { KpiRowTile } from '@ccwis/design/angular';
import type { ApprovalRow, CaseRow, QueueView, ReportRow, ServiceCaseRow } from '../../core/api/ccwis-api';
import type { RoleExtras } from './role-extras';
import type { HomeRole } from './role-profile';

/**
 * Increment 252 (look rollout, home dashboards): what a role's Workspace counts. Everything here
 * is data the Workspace already read for this user; the pure functions below turn it into the
 * kit's tiles, alerts and recent items (role-tiles.spec.ts, role-rail.spec.ts).
 */
export interface RoleData {
  readonly role: HomeRole;
  /** Decides approvals (`workflow.approval.decide`): "Awaiting your approval"; else "Waiting for your supervisor". */
  readonly decides: boolean;
  readonly queue: QueueView;
  /** The approval queue's rows; null while not read or when it failed. */
  readonly approvals: readonly ApprovalRow[] | null;
  /** The supervisor may screen and the reports waiting for screening were read. */
  readonly canScreen: boolean;
  readonly pendingReports: readonly ReportRow[];
  /** The worker's open CPS and service cases (the caseload tile). */
  readonly cases: readonly CaseRow[];
  readonly serviceCases: readonly ServiceCaseRow[];
  readonly serviceFailed: boolean;
  /** The IV-E supervisor assigns; the fiscal supervisor approves payment runs. */
  readonly iveSupervisor: boolean;
  readonly fiscalSupervisor: boolean;
  readonly extras: RoleExtras;
}

const IVE_OPEN = new Set(['to-be-assigned', 'in-progress', 'submitted', 'returned']);
const QA_OPEN = new Set(['assigned', 'returned']);

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type Status = { readonly status: string };
const where =
  (test: (status: string) => boolean) =>
  <T extends Status>(rows: readonly T[]): T[] =>
    rows.filter((r) => test(r.status));

/** The open IV-E determinations of the specialist (not approved, not closed). */
export const iveOpen = where((s) => IVE_OPEN.has(s));
export const qaOpen = where((s) => QA_OPEN.has(s));
export const openAppeals = where((s) => s === 'appeal');
export const exceptions = where((s) => s === 'exception');
export const overStandard = where((s) => s === 'over');
export const icpcToReview = where((s) => s === 'under-review');
export const runsTo = <T extends Status>(rows: readonly T[], status: string): T[] =>
  rows.filter((r) => r.status === status);

/**
 * The KPI tiles: Overdue items and Due today for everyone, then "Awaiting your approval" or
 * "Waiting for your supervisor", then the role's own figure. A tile whose list was not read is
 * left out (never shown as zero).
 */
export function roleTiles(d: RoleData): KpiRowTile[] {
  const c = d.queue.counts;
  const tiles: KpiRowTile[] = [
    {
      key: 'overdue',
      label: 'Overdue items',
      value: c.overdue,
      hint: 'Act on these first',
      tone: 'danger',
      icon: 'warning',
    },
    {
      key: 'today',
      label: 'Due today',
      value: c.today,
      hint: 'Before the end of today',
      tone: 'warning',
      icon: 'calendar_today',
    },
  ];
  if (d.decides) {
    if (d.approvals)
      tiles.push({
        key: 'approvals',
        label: 'Awaiting your approval',
        value: d.approvals.filter((a) => !a.ownSubmission).length,
        hint: 'Open the approval queue',
        tone: 'info',
        icon: 'verified_user',
      });
  } else
    tiles.push({
      key: 'submitted',
      label: 'Waiting for your supervisor',
      value: c.mySubmissionsPending,
      hint: 'Submitted by you',
      tone: 'info',
      icon: 'hourglass_empty',
    });
  const own = ownTile(d);
  if (own) tiles.push({ tone: 'success', ...own });
  return tiles;
}

function ownTile(d: RoleData): KpiRowTile | null {
  const x = d.extras;
  switch (d.role) {
    case 'supervisor':
      return d.canScreen
        ? {
            key: 'screening',
            label: 'Reports waiting for screening',
            value: d.pendingReports.length,
            hint: 'Screening decision needed',
            icon: 'phone',
          }
        : null;
    case 'director':
      return x.workers
        ? {
            key: 'team',
            label: 'Over the caseload standard',
            value: overStandard(x.workers).length,
            hint: `Of ${plural(x.workers.length, 'person', 'people')} in your teams`,
            tone: 'neutral',
            icon: 'groups',
          }
        : null;
    case 'caseworker':
    case 'service':
      return {
        key: 'cases',
        label: 'My caseload',
        value: d.cases.length + d.serviceCases.length,
        hint: d.serviceFailed
          ? `${d.cases.length} CPS · service cases not loaded`
          : `${d.cases.length} CPS · ${d.serviceCases.length} service`,
        icon: 'folder_open',
      };
    case 'ive':
      if (d.iveSupervisor)
        return x.iveUnassigned
          ? {
              key: 'ive-unassigned',
              label: 'Determinations to assign',
              value: x.iveUnassigned.length,
              hint: 'Choose a specialist',
              icon: 'verified',
            }
          : null;
      return x.iveMine
        ? {
            key: 'ive-mine',
            label: 'My open determinations',
            value: iveOpen(x.iveMine).length,
            hint: 'Assigned to you',
            icon: 'verified',
          }
        : null;
    case 'finance':
      if (d.fiscalSupervisor)
        return x.runs
          ? {
              key: 'runs-approve',
              label: 'Payment runs to approve',
              value: runsTo(x.runs, 'submitted').length,
              hint: 'Sent by finance',
              icon: 'attach_money',
            }
          : null;
      return x.validations
        ? {
            key: 'exceptions',
            label: 'Validation exceptions',
            value: exceptions(x.validations).length,
            hint: 'Placement months this month',
            icon: 'attach_money',
          }
        : null;
    case 'qa':
      return x.qaMine
        ? {
            key: 'qa-mine',
            label: 'My open reviews',
            value: qaOpen(x.qaMine).length,
            hint: 'Assigned or returned to you',
            icon: 'assessment',
          }
        : null;
    case 'state':
      return x.icpc
        ? {
            key: 'icpc-review',
            label: 'ICPC requests to review',
            value: icpcToReview(x.icpc).length,
            hint: 'With the compact administrator',
            icon: 'public',
          }
        : null;
    case 'appeal':
      return x.appeals
        ? {
            key: 'appeals',
            label: 'My open appeals',
            value: openAppeals(x.appeals).length,
            hint: 'Under appeal',
            icon: 'flag',
          }
        : null;
    default:
      return null;
  }
}
