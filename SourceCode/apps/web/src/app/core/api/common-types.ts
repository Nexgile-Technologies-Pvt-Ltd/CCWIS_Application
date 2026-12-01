/** Read-model shapes shared by several API areas. */
export interface HistoryEntry {
  readonly at: string;
  readonly action: string;
  readonly actorName: string;
  readonly detail: Record<string, unknown> | null;
}

export interface PersonSummary {
  readonly id: string;
  readonly personNumber: string;
  /** Increment 214 (Q8): shown on screen as "Person ID". */
  readonly personNumberSeq?: number;
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate: string | null;
  readonly sex: string | null;
  readonly county: string | null;
}

export interface TimerView {
  readonly key: string;
  readonly label: string;
  readonly dueAt: string;
}

/** Increment 125 (CJAMS Decision history): one approval request and its outcome. */
export interface DecisionHistoryRow {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly recordId: string;
  readonly submittedAt: string;
  readonly submittedByName: string | null;
  readonly assignedToName: string | null;
  readonly status: string;
  readonly decidedAt: string | null;
  readonly decidedByName: string | null;
  readonly note: string | null;
  /** Increment 156 (CJAMS DECISION grid): the sender's roles and what they added (status, comments…). */
  readonly submittedByRoles?: readonly string[];
  readonly details?: Readonly<Record<string, string>>;
}

/** Increment 145 (CJAMS Supervisor List): a user with their role names and home unit. */
export interface StaffRef {
  readonly id: string;
  readonly displayName: string;
  readonly unit?: string | null;
  readonly homeUnitId?: string | null;
  readonly roles?: readonly string[];
}

/** Increment 145 (CJAMS Assign Case grid, v1 f0072): one worker or supervisor row. */
export interface AssignCandidate {
  readonly id: string;
  readonly displayName: string;
  readonly workerType: string;
  readonly unit: string | null;
  readonly homeUnitId: string | null;
  readonly caseLoad: number;
  readonly totalCases: number;
  readonly available: boolean;
  readonly zipCode: string | null;
}

/** Increment 145: what the Assign Case dialog shows for a new CPS or service case. */
export interface AssignOptionsView {
  readonly caseKind: 'investigation' | 'service';
  readonly caseNumber: string;
  readonly awaitingAssignment: boolean;
  readonly programArea: string;
  readonly subProgramArea: string | null;
  readonly programEditable: boolean;
  /** Increment 175: the responsibilities the case offers (CJAMS: Administrative, Child, Family). */
  readonly responsibilities?: readonly string[];
  readonly programAreas?: readonly { key: string; subAreas: readonly string[] }[];
  readonly units: readonly { id: string; name: string }[];
  readonly defaultUnitId: string | null;
  readonly workers: readonly AssignCandidate[];
  readonly supervisors: readonly AssignCandidate[];
}
