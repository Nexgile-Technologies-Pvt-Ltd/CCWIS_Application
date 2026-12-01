import type { Tx } from '../../../infrastructure/unit-of-work.js';

/** Increment 181: the ports other modules bind for casework (re-exported by casework.api.ts). */
/**
 * What casework needs from investigations, owned here (dependency inversion) because investigation
 * imports casework; investigation binds its implementation at start-up (increment 9).
 */
export interface CaseworkInvestigationPort {
  /** Children with an unsafe safety decision (submitted or approved) on the report's investigation. */
  unsafeChildren(tx: Tx, reportId: string): Promise<string[]>;
  /** Workers of an investigation of the report that is still open (Q8-6 read access). */
  openInvestigationWorkers(tx: Tx, reportId: string): Promise<string[]>;
  /** Increment 178 (Case Connect, FD 16): the CPS contacts and assessments of reports, read through. */
  cpsRecords?(tx: Tx, reportIds: readonly string[]): Promise<CpsRecords>;
}
/** Increment 178: what a connected service case shows of its CPS cases (no narratives). */
export interface CpsRecords {
  readonly contacts: readonly {
    id: string;
    caseNumber: string;
    type: string;
    occurredAt: string;
    location: string | null;
    completed: boolean;
  }[];
  readonly assessments: readonly {
    id: string;
    caseNumber: string;
    type: string;
    result: string | null;
    status: string;
    submittedAt: string | null;
  }[];
}
export interface CaseworkInvestigationBinding {
  bindInvestigation(port: CaseworkInvestigationPort): void;
}
export const CASEWORK_INVESTIGATION_BINDING = Symbol('CASEWORK_INVESTIGATION_BINDING');

/**
 * What casework needs from ICPC, owned here (dependency inversion) because icpc imports casework;
 * icpc binds its implementation at start-up (increment 53, FR8.94).
 */
export interface CaseworkIcpcPort {
  /** The receiving state's approval of an adoptive placement of the child, if any. */
  approvedAdoptivePlacement(
    tx: Tx,
    childPersonId: string,
  ): Promise<{ requestNumber: string; receivingState: string; decisionOn: string | null } | null>;
  /** Increment 65 (Q53-1): the child's latest approved ICPC request of any placement type. */
  approvedPlacement(
    tx: Tx,
    childPersonId: string,
  ): Promise<{ requestNumber: string; receivingState: string; decisionOn: string | null } | null>;
}
export interface CaseworkIcpcBinding {
  bindIcpc(port: CaseworkIcpcPort): void;
}
export const CASEWORK_ICPC_BINDING = Symbol('CASEWORK_ICPC_BINDING');

/**
 * What casework reads from the court module (increment 21: adoption). The court module depends on
 * casework, so it binds this port at start-up instead of casework importing it.
 */
export interface CaseworkCourtPort {
  ordersForChild(
    tx: Tx,
    caseId: string,
    childPersonId: string,
  ): Promise<
    readonly {
      orderedOn: string;
      type: string;
      hearingType: string;
      contraryToWelfare: boolean | null;
      reasonableEffortsPrevent: boolean | null;
      permanencyGoal: string | null;
    }[]
  >;
  /** Types of the petitions filed for the child on the case (increment 26: the 15-of-22 rule). */
  petitionTypesForChild(tx: Tx, caseId: string, childPersonId: string): Promise<readonly string[]>;
  parentalRightsForChild(
    tx: Tx,
    childPersonId: string,
  ): Promise<
    readonly {
      parentPersonId: string;
      status: string;
      appealed: boolean;
      /** Increment 189 (ADP-29): the TPR date. */
      effectiveOn?: string;
    }[]
  >;
  /** Increment 121 (CJAMS closure checklist): legal custody records on the case still open (no end date). */
  openCustodyOnCase(tx: Tx, caseId: string): Promise<readonly { childPersonId: string; custodian: string }[]>;
}
export interface CaseworkCourtBinding {
  bindCourt(port: CaseworkCourtPort): void;
}
export const CASEWORK_COURT_BINDING = Symbol('CASEWORK_COURT_BINDING');

/** What casework reads from the ICWA module (increment 25: the ICWA badge), bound by that module. */
export interface CaseworkIcwaPort {
  /** Whether there is reason to know the child is an Indian child (25 CFR 23.107). */
  reasonToKnow(tx: Tx, childPersonId: string): Promise<boolean>;
}
export interface CaseworkIcwaBinding {
  bindIcwa(port: CaseworkIcwaPort): void;
}
export const CASEWORK_ICWA_BINDING = Symbol('CASEWORK_ICWA_BINDING');

/**
 * Increment 281 (ADP2-30, ADP3-12): the status of a child's IV-E applicable child assessment for
 * adoption, as the adoption planning stop shows it (eligibility owns the record).
 */
export interface AcaStatusFact {
  readonly id: string;
  /** to-be-assigned | in-progress | submitted | returned | approved (`ive.assistance-determination`). */
  readonly status: string;
  readonly statusLabel: string;
  /** Code value of `ive-aca-status` (applicable | non-applicable | incomplete), once decided. */
  readonly decision: string | null;
  readonly decisionLabel: string | null;
  /** The IV-E supervisor who approved it, and when. */
  readonly approvedBy: string | null;
  readonly approvedAt: string | null;
}
export interface AcaStatusSource {
  acaStatus(tx: Tx, caseId: string, childPersonId: string): Promise<AcaStatusFact | null>;
}
