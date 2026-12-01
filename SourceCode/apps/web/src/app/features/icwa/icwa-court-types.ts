/** Increment 179: the MIFPA court records of a child (GET icwa/children/:id/mifpa and /emergency). */
export interface ActiveEffort {
  id: string;
  caseId: string;
  effortOn: string;
  element: string;
  description: string;
  partners: string | null;
  familyResponse: string | null;
  outcome: string | null;
  siblingGroupId: string | null;
}
export interface EffortPeriod {
  id: string;
  version: number;
  caseId: string;
  periodFrom: string;
  periodTo: string;
  status: string;
  adequacy: string | null;
  determinedBy: string | null;
  determinedOn: string | null;
  efforts: string[];
  missingElements: string[];
}
export interface Preference {
  id: string;
  version: number;
  caseId: string;
  placedOn: string;
  proceeding: string;
  orderSource: string;
  tribeOrder: string[] | null;
  category: string;
  rank: number | null;
  searchOn: string | null;
  deviation: boolean;
  goodCause: string | null;
  courtFindingOn: string | null;
  tribalInput: string | null;
  tribalInputOn: string | null;
}
export interface Witness {
  id: string;
  version: number;
  caseId: string;
  fullName: string;
  qualification: string;
  proceeding: string;
  exceptionReason: string | null;
  testimonyOn: string | null;
  testimonySummary: string | null;
}
export interface Consent {
  id: string;
  version: number;
  caseId: string;
  consentingPersonId: string;
  consentBy: string;
  consentType: string;
  consentOn: string;
  judge: string;
  court: string;
  explainedIn: string;
  status: string;
  finalDecreeOn: string | null;
  withdrawnOn: string | null;
  childReturnedOn: string | null;
}
export interface MifpaView {
  activeEfforts: { elements: string[]; periods: EffortPeriod[]; efforts: ActiveEffort[] };
  preferences: Preference[];
  witnesses: Witness[];
  consents: Consent[];
}
export interface Emergency {
  id: string;
  version: number;
  caseId: string;
  removedAt: string;
  imminentHarm: string | null;
  hearingDueAt: string;
  hearingHeldOn: string | null;
  endsBy: string;
  status: string;
  extendedOn: string | null;
  endedOn: string | null;
  endReason: string | null;
}
export interface TransferReview {
  id: string;
  version: number;
  caseId: string;
  transferId: string;
  dueOn: string;
  status: string;
  heldOn: string | null;
}
export interface EmergencyView {
  proceedings: Emergency[];
  transferReviews: TransferReview[];
}
export interface ComplianceView {
  icwaStatus: string;
  overdue: number;
  timeline: { key: string; label: string; dueOn: string | null; status: string; ruleRef: string }[];
  activeEfforts: { periodFrom: string; periodTo: string; efforts: number; missingElements: string[] } | null;
  placement: {
    current: { category: string; proceeding: string; rank: number | null } | null;
    deviations: number;
  };
  court: { witnesses: number; testimony: number; transfer: string | null; emergencyActive: boolean };
  consents: { executed: number; withdrawn: number };
}
