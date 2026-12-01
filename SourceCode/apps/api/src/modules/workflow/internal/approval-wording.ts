import { type DecisionTable, evaluate } from '@ccwis/engine-rules';

/** Increment 249 (spec part B, Q-A4): how the inbox words each approval kind's decision. */
export const APPROVAL_WORDING_RULE = 'work.approval-decisions';

/**
 * The inbox's words for one approval kind: the return button ("Reject", "Return to worker",
 * "Return"), the word after "Please confirm decision : " and in the history, and the toasts (empty
 * for the generic "Approved: <item>").
 */
export interface ApprovalWording {
  readonly returnLabel: string;
  readonly returnedWord: string;
  readonly approvedMessage: string;
  readonly returnedMessage: string;
}

/**
 * Evaluates `work.approval-decisions` for one kind: null when the table is not configured (a tenant
 * whose product defaults predate 249) or gives no row, so the screen keeps its generic words. The
 * wording is data (PR5); this only reads it.
 */
export function approvalWording(table: DecisionTable | null, kind: string): ApprovalWording | null {
  if (!table) return null;
  const out = evaluate(table, { kind }).outputs[0];
  if (!out) return null;
  const text = (k: string) => String(out[k] ?? '');
  if (!text('returnLabel')) return null;
  return {
    returnLabel: text('returnLabel'),
    returnedWord: text('returnedWord') || text('returnLabel'),
    approvedMessage: text('approvedMessage'),
    returnedMessage: text('returnedMessage'),
  };
}
