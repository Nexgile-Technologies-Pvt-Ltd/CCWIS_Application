import type { ApprovalRow } from '../../core/api/queue-types';

/**
 * Increment 249 (spec part B, B4, B6, B10, B12-B14; Q-A4): the words of one approval decision,
 * read from the item's `wording` (the rule `work.approval-decisions`). The queue has two decisions;
 * "Reject" and "Return to worker" are the video's names for its return. Without wording (a tenant
 * whose product defaults predate 249) the words stay generic.
 */
export type Decision = 'approve' | 'return';

type Row = Pick<ApprovalRow, 'title' | 'wording'>;

/** The return button: "Reject", "Return to worker" or "Return". */
export const returnLabel = (a: Row): string => a.wording?.returnLabel || 'Return';

/** The decision in one word: "Approved", "Rejected", "Returned to worker", "Returned". */
export const decisionWord = (a: Row, d: Decision): string =>
  d === 'approve' ? 'Approved' : a.wording?.returnedWord || 'Returned';

/** The one confirmation of the video: "Please confirm decision : Approved". */
export const confirmHeading = (a: Row, d: Decision): string =>
  `Please confirm decision : ${decisionWord(a, d)}`;

/** The dialog's confirm button. */
export const confirmLabel = (a: Row, d: Decision): string => (d === 'approve' ? 'Approve' : returnLabel(a));

/** A comment is required on a reject or a return (the server checks it too). */
export const commentRequired = (d: Decision): boolean => d === 'return';

/** The message when the comment is missing, or null. */
export function commentProblem(a: Row, d: Decision, note: string): string | null {
  return commentRequired(d) && !note.trim() ? `Enter a comment before you choose ${returnLabel(a)}.` : null;
}

/**
 * The success toast: the handler's own (a purchase authorization's new status), else the kind's
 * message word for word ("Child removal approved successfully", "YTP approved successfully"), else
 * "Approved: <item>" / "Rejected: <item>".
 */
export function decisionToast(a: Row, d: Decision, result?: { readonly toast?: string } | null): string {
  if (d === 'approve') return result?.toast || a.wording?.approvedMessage || `Approved: ${a.title}`;
  return a.wording?.returnedMessage || `${decisionWord(a, d)}: ${a.title}`;
}

/** The history's decision column: the word the item was decided with. */
export const historyWord = (a: Row & Pick<ApprovalRow, 'status'>): string =>
  decisionWord(a, a.status === 'approved' ? 'approve' : 'return');
