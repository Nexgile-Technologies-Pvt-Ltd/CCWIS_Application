/** The work queue and the approval inbox (moved from cps-types.ts at 400 lines). */
export interface QueueItem {
  readonly id: string;
  readonly group: 'overdue' | 'today' | 'new' | 'upcoming' | 'done';
  readonly kind: 'timer' | 'approval';
  readonly title: string;
  readonly detail: string;
  readonly dueAt: string | null;
  readonly link: string;
}
export interface QueueView {
  readonly groups: Record<QueueItem['group'], QueueItem[]>;
  readonly counts: { overdue: number; today: number; awaitingApproval: number; mySubmissionsPending: number };
}
export interface ApprovalRow {
  readonly id: string;
  readonly version: number;
  readonly kind: string;
  readonly title: string;
  readonly summary: string;
  readonly submittedAt: string;
  readonly dueAt: string | null;
  readonly ownSubmission: boolean;
  readonly link: string;
  /** Increment 94 (CJAMS inbox): tab, event description and the people involved. */
  readonly group?: string;
  readonly event?: string;
  readonly submittedByName?: string;
  readonly assignedTo?: string | null;
  readonly assignedToMe?: boolean;
  readonly assignedToName?: string | null;
  /** History only. */
  readonly status?: string;
  readonly decidedByName?: string | null;
  readonly decidedAt?: string | null;
  readonly note?: string | null;
  /** Increment 156 (CJAMS inbox columns): the record's facts and what the submitter added. */
  readonly columns?: {
    readonly caseNumber: string | null;
    readonly intakeNumber: string | null;
    readonly headOfHousehold: string | null;
    readonly receivedAt: string | null;
    readonly serviceType: string | null;
    readonly serviceSubType: string | null;
  } | null;
  readonly reference?: string | null;
  readonly subType?: string | null;
  readonly comments?: string | null;
  /**
   * Increment 202 (A-12): the decision is needed within these hours of submission (the configurable
   * rule `work.approval-24h`), why, and by when (ISO); null when no fast decision is needed.
   */
  readonly within?: { readonly hours: number; readonly reason: string; readonly by: string } | null;
  /** Increment 243 (OOH-31): the record the decision is about (the placement review reads it). */
  readonly subjectType?: string;
  readonly subjectId?: string;
  /**
   * Increment 249 (spec part B, Q-A4): this kind's decision words from `work.approval-decisions`
   * (Reject / Return to worker / Return, the confirmation word, the toasts); null without the table.
   */
  readonly wording?: {
    readonly returnLabel: string;
    readonly returnedWord: string;
    readonly approvedMessage: string;
    readonly returnedMessage: string;
  } | null;
}

/** Increment 157 (CJAMS SEARCH): one global search hit, already trimmed by the record's read rule. */
export interface GlobalSearchHit {
  readonly type: 'person' | 'report' | 'case' | 'provider' | 'document';
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly score: number;
  readonly link: string;
}
export interface GlobalSearchResult {
  readonly hits: readonly GlobalSearchHit[];
  /** False when the search index is not set up or not reachable. */
  readonly available: boolean;
  /** Increment 164: the page shown and whether another follows (absent before 164). */
  readonly page?: number;
  readonly hasMore?: boolean;
}
