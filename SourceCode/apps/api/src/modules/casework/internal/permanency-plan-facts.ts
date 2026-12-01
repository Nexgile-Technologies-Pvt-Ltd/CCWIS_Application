/**
 * Increment 235 (spec part B, B10): the read-only facts of a permanency plan. Pure, so each rule
 * has a unit test; the labels of the keys are the code tables permanency-tpr-status and
 * permanency-review-status (data).
 */

/** A parent's rights to the child as the court port gives them (CourtLink). */
export interface ParentalRightsFact {
  readonly parentPersonId: string;
  readonly status: string;
  readonly appealed: boolean;
  readonly effectiveOn?: string;
}

export interface ParentRights {
  readonly status: string;
  readonly effectiveOn: string | null;
  readonly appealed: boolean;
}

export interface TprSummary {
  /** none | partial | all (code table permanency-tpr-status). */
  readonly status: 'none' | 'partial' | 'all';
  readonly parent1: ParentRights | null;
  readonly parent2: ParentRights | null;
}

/**
 * TPR STATUS, TPR PARENT 1 DATE and TPR PARENT 2 DATE: the court's recorded end of the rights of
 * Parent 1 and Parent 2 to the child (termination, relinquishment, a deceased parent; a denied
 * petition is not returned by the court module). The earliest record per parent counts.
 */
export function tprSummary(
  rights: readonly ParentalRightsFact[],
  parent1: string | null,
  parent2: string | null,
): TprSummary {
  const of = (parent: string | null): ParentRights | null => {
    if (!parent) return null;
    const mine = rights
      .filter((r) => r.parentPersonId === parent)
      .sort((a, b) => (a.effectiveOn ?? '').localeCompare(b.effectiveOn ?? ''));
    const first = mine[0];
    return first
      ? { status: first.status, effectiveOn: first.effectiveOn ?? null, appealed: first.appealed }
      : null;
  };
  const p1 = of(parent1);
  const p2 = of(parent2);
  const parents = [parent1, parent2].filter(Boolean).length;
  const ended = [p1, p2].filter(Boolean).length;
  const status = ended === 0 ? 'none' : ended === parents ? 'all' : 'partial';
  return { status, parent1: p1, parent2: p2 };
}

/**
 * PLAN REVIEW STATUS on the plans grid (code table permanency-review-status): only the current
 * (approved) plan is reviewed; a review the worker sent waits for the supervisor; otherwise the
 * open review timer is due or overdue.
 */
export function planReviewStatus(
  planStatus: string,
  latestReviewStatus: string | null,
  dueOn: string | null,
  today: string,
): 'not-applicable' | 'submitted' | 'due' | 'overdue' {
  if (planStatus !== 'approved') return 'not-applicable';
  if (latestReviewStatus === 'submitted') return 'submitted';
  if (!dueOn) return 'not-applicable';
  return dueOn < today ? 'overdue' : 'due';
}

/** The decision table `casework.permanency-review-due` (increment 265, decision Q4). */
export const REVIEW_DUE_TABLE = 'casework.permanency-review-due';

/** What the review due date counts from (`basis` of `casework.permanency-review-due`). */
export interface ReviewDueRule {
  readonly basis: string;
  readonly days: number;
}

const DAY = 86_400_000;

/** `YYYY-MM-DD` plus whole days (calendar days; no time zone involved). */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/**
 * PLAN REVIEW DUE DATE (increment 265, decision Q4; GAP1-17, GAP4-5, GAP4-32, ADP1-12): the rule's
 * days after its basis. `latest-open-removal` counts from the start of the child's latest open
 * removal and is blank without one (01/15 + 180 = 07/14); `plan-approval` from the approval.
 */
export function reviewDueOn(
  rule: ReviewDueRule,
  facts: { readonly latestOpenRemovalOn: string | null; readonly approvedOn: string | null },
): string | null {
  const from =
    rule.basis === 'latest-open-removal'
      ? facts.latestOpenRemovalOn
      : rule.basis === 'plan-approval'
        ? facts.approvedOn
        : null;
  return from && rule.days > 0 ? addDays(from, rule.days) : null;
}

/** "(144 days overdue)": whole days after the due date; 0 when not yet overdue. */
export function overdueDays(dueOn: string | null, today: string): number {
  if (!dueOn || dueOn >= today) return 0;
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueOn}T00:00:00Z`)) / DAY);
}

/**
 * Increment 265 (GAP1-17, GAP1-45, ADP1-12): the Proceed action of a plan row. Only the current
 * (approved) plan proceeds, into the planning of its primary goal's family, else its concurrent
 * goal's (guardianship or adoption; the families come from `casework.permanency-goal`).
 */
export function proceedTarget(
  planStatus: string,
  primaryFamily: string | null,
  concurrentFamily: string | null,
): 'guardianship' | 'adoption' | null {
  if (planStatus !== 'approved') return null;
  for (const family of [primaryFamily, concurrentFamily])
    if (family === 'guardianship' || family === 'adoption') return family;
  return null;
}

/** Increment 118: deciding an item sent to another supervisor (a manager covering). */
const REASSIGN = 'workflow.approval.reassign';

/**
 * Whether the signed-in user may decide a pending approval on the record page (as the closure
 * DECISION tab, increment 156): a supervisor who approves cases, did not send it, and it went to
 * them or to nobody in particular (or they cover for others).
 */
export function mayDecide(
  pending: { submittedBy: string; assignedTo: string | null } | null,
  who: { userId: string; caps: readonly string[] },
): boolean {
  return (
    pending !== null &&
    who.caps.includes('casework.case.approve') &&
    pending.submittedBy !== who.userId &&
    (!pending.assignedTo || pending.assignedTo === who.userId || who.caps.includes(REASSIGN))
  );
}
