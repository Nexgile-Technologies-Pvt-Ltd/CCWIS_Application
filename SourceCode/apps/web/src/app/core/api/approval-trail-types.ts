/**
 * Increment 231 (OOH-D-32): one request and its decision in a record's approval trail, oldest first
 * (`GET approvals/subjects/:subjectType/:subjectId/trail`; `ApprovalTrailRow` in workflow.api).
 */
export interface ApprovalTrailRow {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  /** pending | approved | returned | cancelled */
  readonly status: string;
  readonly requestedAt: string;
  readonly requestedByName: string;
  readonly assignedToName: string | null;
  readonly decidedAt: string | null;
  readonly decidedByName: string | null;
  /** What the worker sent with the request: the comments, else the request summary. */
  readonly justification: string;
  /** The approver's reason (required on a return). */
  readonly note: string | null;
  /** Increment 242: the request's version (If-Match when deciding from the record). */
  readonly version?: number;
}

/** The subject types whose trail the server guards (increment 231). */
export type ApprovalTrailSubject =
  | 'casework.placement'
  | 'casework.living-arrangement'
  // Increment 242 (B4): the supervisor's Removal History.
  | 'casework.removal'
  // Increment 274: the guardianship agreement's approval grid (GAP1-36).
  | 'finance.subsidy-agreement';
