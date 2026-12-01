import { dueInfo, type GridColumn, type KpiTile } from '@ccwis/design/angular';
import type { CaseRow } from '../../core/api/ccwis-api';
import { statusOf } from '../../shared/labels';

/**
 * The CPS case list's tiles and columns (moved from case-list.component.ts in increment 253, the
 * look kit rollout, to keep the page under the 400-line limit; the figures are in
 * case-list-figures.ts). Unchanged in what they count; the status and next due are now pills.
 */

/** Increment 82: KPI tiles over the cases; choosing one shows its cases below. */
export const CASE_TILES: KpiTile<CaseRow>[] = [
  {
    key: 'overdue',
    label: 'Next step overdue',
    context: 'Act on these first',
    match: (r) => Boolean(r.nextDue && Date.parse(r.nextDue.dueAt) < Date.now()),
    tone: 'error',
    icon: 'error',
  },
  {
    key: 'assigned',
    label: 'Not yet accepted',
    context: 'Assigned to a worker',
    match: (r) => r.status === 'assigned',
    tone: 'warning',
    icon: 'hourglass_empty',
  },
  {
    key: 'open',
    label: 'Open',
    context: 'Investigation or assessment under way',
    match: (r) => r.status === 'open',
    tone: 'info',
    icon: 'folder_open',
  },
  {
    key: 'completion',
    label: 'Completion requested',
    context: 'With the supervisor',
    match: (r) => r.status === 'completion-requested',
    tone: 'info',
    icon: 'verified_user',
  },
  {
    key: 'completed',
    label: 'Completed',
    context: 'Finding recorded',
    match: (r) => r.status === 'completed',
    tone: 'success',
    icon: 'check_circle',
  },
];

export const CASE_COLUMNS: GridColumn<CaseRow>[] = [
  {
    key: 'c',
    label: 'Case',
    value: (r) => r.caseNumber,
    sortable: true,
    link: (r) => `/app/investigation/cases/${r.id}`,
  },
  { key: 't', label: 'Type', value: (r) => r.caseLabel, sortable: true },
  { key: 'f', label: 'Alleged victims', value: (r) => r.focus || '—', sortable: true },
  {
    key: 's',
    label: 'Status',
    value: (r) => statusOf(r.status).label,
    sortable: true,
    // Increment 253 (look kit): the status as a pill in its tone (the words carry the meaning).
    pill: (r) => statusOf(r.status).tone,
  },
  { key: 'w', label: 'Worker', value: (r) => r.worker, sortable: true },
  {
    key: 'd',
    label: 'Next due',
    value: (r) =>
      r.nextDue ? `${r.nextDue.label.split(' · ')[0]}: ${dueInfo(r.nextDue.dueAt)?.label ?? ''}` : '—',
    // Increment 253: the due pill in the tone of its words (overdue, due soon, days left).
    pill: (r) => (r.nextDue ? (dueInfo(r.nextDue.dueAt)?.tone ?? null) : null),
  },
];
