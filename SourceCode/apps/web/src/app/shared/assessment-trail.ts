import type { RailApproval } from '@ccwis/design/angular';
import { statusLabel } from './assessment-lifecycle';

/** One event of an instance's history (increment 201). */
export interface HistoryEvent {
  readonly at: string;
  readonly by: string;
  readonly status: string;
}

const ACTIONS: Readonly<Record<string, string>> = {
  submitted: 'Submitted',
  resubmitted: 'Submitted again',
  revised: 'Changed',
  approved: 'Approved',
  returned: 'Rejected',
  completed: 'Completed',
  copied: 'Copied',
};

/**
 * The approval trail of an instance for the form rail: its history in order, in words; the
 * supervisor's note goes with the latest decision (approved or rejected).
 */
export function approvalTrail(
  history: readonly HistoryEvent[],
  decisionNote: string | null,
  format: (iso: string) => string,
  label?: (status: string) => string,
): RailApproval[] {
  const decisions = history.map((h, i) => (h.status === 'approved' || h.status === 'returned' ? i : -1));
  const lastDecision = Math.max(-1, ...decisions);
  return history.map((h, i) => ({
    key: `${i}-${h.at}`,
    at: format(h.at),
    actor: h.by,
    action: ACTIONS[h.status] ?? statusLabel(h.status, label),
    ...(i === lastDecision && decisionNote ? { comment: decisionNote } : {}),
  }));
}
