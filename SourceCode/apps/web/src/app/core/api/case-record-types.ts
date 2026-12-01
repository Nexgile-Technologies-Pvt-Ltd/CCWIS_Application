/** Increment 105: a report about the same people and the case it opened. */
export interface RelatedReport {
  readonly reportId: string;
  readonly reportNumber: string;
  readonly receivedAt: string;
  readonly purpose: string;
  readonly decision: string | null;
  readonly investigationId: string | null;
  readonly serviceCaseId: string | null;
}

/** Increment 120 (CJAMS ASSIGNMENTS): one dated assignment of a user to a case. */
export interface CaseAssignment {
  readonly id: string;
  readonly userId: string;
  readonly userName: string;
  readonly responsibility: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly endReason: string | null;
  /** Increment 152 (CJAMS ASSIGNMENTS grid): who assigned, the assignee's unit and local department. */
  readonly assignedByName?: string;
  readonly unit?: string | null;
  readonly localDepartment?: string | null;
}

/** Increment 153: one changed value in a CJAMS history grid (allegation HISTORY, findings audit). */
export interface ChangeEntry {
  readonly updatedOn: string;
  readonly updatedBy: string;
  readonly field: string;
  readonly current: string;
  readonly previous: string;
}
