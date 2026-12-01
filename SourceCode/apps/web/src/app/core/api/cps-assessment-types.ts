/** Increment 147 (CJAMS assessment lifecycle): the record's times, names, review and history. */
export interface CpsAssessmentRecord {
  readonly version?: number;
  readonly childPersonIds?: string[];
  readonly createdBy?: string;
  readonly createdByName?: string | null;
  /** Video 1 f0207 (CJAMS UPDATED BY): who last changed the assessment. */
  readonly updatedByName?: string | null;
  readonly updatedAt?: string;
  readonly submittedAt?: string | null;
  readonly routedTo?: string | null;
  readonly routedToName?: string | null;
  readonly decidedAt?: string | null;
  readonly decidedByName?: string | null;
  readonly decisionNote?: string | null;
  readonly supervisorSignature?: string | null;
  readonly reviewedOn?: string | null;
  readonly history?: readonly { at: string; by: string; status: string }[];
}
