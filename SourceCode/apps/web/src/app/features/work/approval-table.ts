import { dueInfo, type KitTone, shortDateTime } from '@ccwis/design/angular';
import type { ApprovalRow } from '../../core/api/queue-types';
import { approvalKind } from './approval-columns';
import { decideAction, returnAction } from './approval-queue';

/**
 * Mockups 2026-11-06 (Approval Queue): the pure model of the queue's table. One row per pending
 * decision with the case (its link), what it is, who sent it and when, the due pill, the status and
 * the decision buttons. The decision buttons keep the accessible names of increments 83, 225, 243
 * and 249 ("Approve <item>", "Review <item>", "Case Connect <item>", "Decide <item>"); Return or
 * Reject moves into the row's "More actions" menu with its name unchanged.
 */
export interface ApprovalTableRow {
  readonly key: string;
  /** The case number shown, the record link and the link's accessible name (the item's title). */
  readonly id: { readonly label: string; readonly link: string; readonly name: string } | null;
  readonly type: string;
  /** The event and the summary, on a second line. */
  readonly detail: string;
  readonly by: string;
  readonly submitted: string;
  readonly due: { readonly label: string; readonly tone: KitTone };
  /** Increment 202's flag, as a second pill under the due time. */
  readonly fast: { readonly label: string; readonly tone: KitTone } | null;
  /** Who it waits for, under the status pill. */
  readonly waits: string;
  readonly decide: { readonly label: string; readonly name: string; readonly disabled: boolean };
  readonly ret: { readonly label: string; readonly name: string } | null;
}

const caseNumber = (a: ApprovalRow) => a.columns?.caseNumber ?? a.title.split(' · ').pop() ?? a.title;

/** "Safety assessment" from "Safety assessment · CPS-26-00001" when the id link shows the number. */
function what(a: ApprovalRow, id: string): string {
  const suffix = ` · ${id}`;
  return a.title.endsWith(suffix) ? a.title.slice(0, -suffix.length) : a.title;
}

/** Who the decision waits for, in words (the 257 queue's pills). */
export function waitsFor(a: ApprovalRow): string {
  if (a.ownSubmission) return 'Your submission';
  if (a.assignedToMe) return 'Assigned to you';
  return a.assignedToName ? `Assigned to ${a.assignedToName}` : 'Any supervisor';
}

/** How one pending decision reads in the table. */
export function tableRow(a: ApprovalRow, now: number): ApprovalTableRow {
  const id = a.link ? caseNumber(a) : '';
  const due = dueInfo(a.dueAt, new Date(now));
  const decide = decideAction(a);
  const ret = returnAction(a);
  return {
    key: a.id,
    id: a.link ? { label: id, link: a.link, name: a.title } : null,
    type: a.link ? what(a, id) : a.title,
    detail: [a.event || approvalKind(a), a.summary].filter(Boolean).join(' • '),
    by: a.submittedByName ?? '—',
    submitted: shortDateTime(a.submittedAt),
    due: due ? { label: due.label, tone: due.tone } : { label: 'No due time', tone: 'neutral' },
    fast: a.within
      ? { label: '24 hour approval', tone: Date.parse(a.within.by) < now ? 'danger' : 'warning' }
      : null,
    waits: waitsFor(a),
    decide: { label: decide.label, name: decide.name, disabled: a.ownSubmission },
    ret: ret.disabled ? null : { label: ret.label, name: ret.name },
  };
}

/** The table's sortable columns. */
export type ApprovalSortKey = 'case' | 'type' | 'by' | 'submitted' | 'due' | 'status';
export interface ApprovalSort {
  readonly key: ApprovalSortKey;
  readonly dir: 1 | -1;
}

const SORT_VALUE: Record<ApprovalSortKey, (a: ApprovalRow) => string | number> = {
  case: (a) => caseNumber(a),
  type: (a) => a.title,
  by: (a) => a.submittedByName ?? '',
  submitted: (a) => a.submittedAt,
  due: (a) => (a.dueAt ? Date.parse(a.dueAt) : Number.MAX_SAFE_INTEGER),
  status: (a) => waitsFor(a),
};

/** The rows in a header's order; none keeps the queue's order (the earliest due first). */
export function sortApprovals(
  rows: readonly ApprovalRow[],
  sort: ApprovalSort | null,
): readonly ApprovalRow[] {
  if (!sort) return rows;
  const by = SORT_VALUE[sort.key];
  return [...rows].sort((a, b) => {
    const x = by(a);
    const y = by(b);
    const order =
      typeof x === 'number' && typeof y === 'number'
        ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true });
    return order * sort.dir;
  });
}

/** The next sort for a header: ascending, descending, then the queue's order again. */
export function nextSort(current: ApprovalSort | null, key: ApprovalSortKey): ApprovalSort | null {
  if (current?.key !== key) return { key, dir: 1 };
  return current.dir === 1 ? { key, dir: -1 } : null;
}
