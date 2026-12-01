import type { KpiTile } from '@ccwis/design/angular';
import type { ReportRow } from '../../core/api/ccwis-api';

/**
 * The intake list's status tiles and its time-left column (moved out of intake-list.component.ts
 * in increment 224 when the list gained its rail; unchanged).
 */
/** Hours and minutes until the screening decision is due, or how long it is overdue. */
export function timeLeft(r: ReportRow): string {
  if (r.status !== 'pending-approval') return '—';
  if (!r.decisionDueAt) return 'Non CPS';
  const ms = Date.parse(r.decisionDueAt) - Date.now();
  const abs = Math.abs(ms);
  const h = Math.floor(abs / 3_600_000);
  const m = Math.floor((abs % 3_600_000) / 60_000);
  return ms >= 0 ? `${h} h ${m} min left` : `Overdue ${h} h ${m} min`;
}

/** Increment 82: KPI tiles over the list; choosing one shows its reports below. */
export const INTAKE_TILES: KpiTile<ReportRow>[] = [
  {
    key: 'draft',
    label: 'Drafts',
    context: 'Still being recorded',
    match: (r) => r.status === 'draft',
    tone: 'neutral',
    icon: 'edit',
  },
  {
    key: 'pending',
    label: 'Waiting for screening',
    context: 'With the supervisor',
    match: (r) => r.status === 'pending-approval',
    tone: 'info',
    icon: 'hourglass_empty',
  },
  {
    key: 'returned',
    label: 'Returned',
    context: 'Changes asked for',
    match: (r) => r.status === 'returned',
    tone: 'warning',
    icon: 'error',
  },
  {
    key: 'in',
    label: 'Screened in',
    context: 'Opened a response',
    match: (r) => r.status === 'screened-in' && Boolean(r.investigationId || r.serviceCaseId),
    tone: 'success',
    icon: 'check_circle',
  },
  {
    // Increment 119 (CJAMS "Closed at intake": information and referral, ROA-CPS in state).
    key: 'closed',
    label: 'Closed at intake',
    context: 'No case opened',
    match: (r) => r.status === 'screened-in' && !r.investigationId && !r.serviceCaseId,
    tone: 'neutral',
    icon: 'task_alt',
  },
  {
    key: 'out',
    label: 'Screened out',
    context: 'No response needed',
    match: (r) => r.status === 'screened-out',
    tone: 'neutral',
    icon: 'remove_circle',
  },
];
