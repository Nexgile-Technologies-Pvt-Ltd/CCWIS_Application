import type { ApprovalRow } from '../core/api/ccwis-api';

/**
 * Increment 197 (UX rollout, docs/design/ux-redesign-2026-11.md "Role dashboards"): the figures of
 * the approvals waiting for a decision, for the supervisor's workspace rail and the approval queue's
 * rail. Only rows someone else submitted count (you cannot approve your own, PR3). The rail shows
 * no item titles: the queue's grid holds the links, so the rail never repeats a row's name.
 */
export interface ApprovalGroupCount {
  readonly key: string;
  readonly label: string;
  readonly count: number;
}

export interface ApprovalFigures {
  /** Decisions waiting (others' submissions). */
  readonly waiting: number;
  /** Of those, the ones assigned to the signed-in user by name. */
  readonly assignedToMe: number;
  /** Past their due time. */
  readonly overdue: number;
  /**
   * Increment 202 (A-12): the ones the rule `work.approval-24h` flags for a fast decision, and how
   * many of those are past that deadline.
   */
  readonly fast: { readonly flagged: number; readonly late: number };
  /** By inbox group (cases, assessments, finance, other), largest first; empty groups left out. */
  readonly byGroup: readonly ApprovalGroupCount[];
  /** The longest-waiting decision: what kind it is and how long it has waited. */
  readonly oldest: { readonly what: string; readonly waited: string; readonly submittedAt: string } | null;
}

const GROUP_LABEL: Readonly<Record<string, string>> = {
  case: 'Case decisions',
  assessment: 'Assessments',
  finance: 'Finance',
  other: 'Other',
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** "3 days", "1 day", "5 hours", "under an hour": how long since `iso`. */
export function waitedFor(iso: string, now: number): string {
  const ms = Math.max(0, now - Date.parse(iso));
  if (ms >= DAY) {
    const d = Math.floor(ms / DAY);
    return `${d} ${d === 1 ? 'day' : 'days'}`;
  }
  if (ms >= HOUR) {
    const h = Math.floor(ms / HOUR);
    return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  }
  return 'under an hour';
}

export function approvalFigures(
  rows: readonly ApprovalRow[],
  now: number,
  kind: (a: ApprovalRow) => string = (a) => a.event || a.kind,
): ApprovalFigures {
  const waiting = rows.filter((r) => !r.ownSubmission);
  const groups = new Map<string, number>();
  for (const r of waiting) {
    const g = GROUP_LABEL[r.group ?? 'other'] ? (r.group ?? 'other') : 'other';
    groups.set(g, (groups.get(g) ?? 0) + 1);
  }
  const byGroup = [...groups]
    .map(([key, count]) => ({ key, label: GROUP_LABEL[key] ?? key, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const first = [...waiting].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))[0];
  return {
    waiting: waiting.length,
    assignedToMe: waiting.filter((r) => r.assignedToMe).length,
    overdue: waiting.filter((r) => r.dueAt && Date.parse(r.dueAt) < now).length,
    fast: {
      flagged: waiting.filter((r) => r.within).length,
      late: waiting.filter((r) => r.within && Date.parse(r.within.by) < now).length,
    },
    byGroup,
    oldest: first
      ? { what: kind(first), waited: waitedFor(first.submittedAt, now), submittedAt: first.submittedAt }
      : null,
  };
}
