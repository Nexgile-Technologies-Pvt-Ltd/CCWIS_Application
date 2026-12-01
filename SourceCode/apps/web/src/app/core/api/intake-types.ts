/**
 * Increment 148 (CJAMS intake Narrative and Decision tabs): the formatted narrative and its
 * last-updated time, the History Clearance Information (sanitised rich text from the server), the
 * communication's label (retired values too), when the intake was created, what the purpose shows
 * and requires, the jurisdictions a draft can choose, and the Decision grid.
 */
/** Increment 173: the details tab's name (CJAMS "ROA CPS") and the supervisor's choices. */
export interface IntakePurposeExtras {
  readonly detailsLabel?: string;
  readonly decisionActions?: string[];
  readonly decisionLabels?: Record<string, string>;
}

export interface ReportFieldsView {
  readonly narrativeHtml?: string | null;
  readonly narrativeUpdatedAt?: string | null;
  readonly historyClearanceInfo?: string | null;
  readonly channelLabel?: string;
  readonly createdAt?: string;
  readonly purposeFields?: {
    anonymousReporter: boolean;
    historyClearanceRequired: boolean;
    /** Increment 173: Reporter Details or the I&R Requester Details; the Decision tab's lists. */
    reporterBlock?: 'reporter' | 'requester';
    workerStatusTable?: string;
    workerStatusFixed?: boolean;
    recommendationTable?: string;
    recommendationFixed?: boolean;
    complaintType?: string;
    /** Increment 190 (ROH-18): the supervisor's Decision Status list on approval (empty: none). */
    supervisorStatusTable?: string;
  };
  /** Increment 173: values of the details form's read-only fields (ROA State in state). */
  readonly detailsContext?: Record<string, string>;
  readonly jurisdictions?: string[];
  readonly decisionRows?: { subType: string; codeTable: string; recommendation: string | null }[];
  readonly workerStatus?: string | null;
  /** CPS-021: the worker's recommendation per sub-type, saved before submit. */
  readonly intakeRecommendations?: Record<string, string> | null;
  /** Increment 190 (ROH-18): the supervisor's Decision Status recorded with the approval. */
  readonly supervisorStatus?: string | null;
}
