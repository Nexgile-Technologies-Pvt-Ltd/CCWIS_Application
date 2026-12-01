/** Increment 225: what the Case Connect dialog knows about a CPS case. */
export interface CaseConnectStatus {
  readonly connected: { id: string; caseNumber: string; status: string } | null;
  readonly request: {
    readonly id: string;
    readonly note: string;
    readonly existingCaseId: string | null;
    readonly submittedBy: string;
    readonly submittedAt: string;
    readonly mine: boolean;
  } | null;
  readonly unsafeAssessment: boolean;
  readonly blocking: boolean;
  readonly familyCases: readonly FamilyCase[];
}

/** B1 "Re-use": one of the family's open service cases, as the supervisor's grid shows it. */
export interface FamilyCase {
  readonly id: string;
  readonly caseNumber: string;
  readonly status: string;
  readonly county?: string | null;
  readonly startOn?: string;
  readonly endOn?: string | null;
}

/** Increment 225: the service case a Case Connect decision opened or connected. */
export interface CaseConnectResult {
  readonly serviceCaseId: string;
  readonly caseNumber: string;
  readonly created: boolean;
  readonly awaitingAssignment: boolean;
}
