import type { FormResponse } from '@ccwis/engine-forms';
import type { HistoryEntry, PersonSummary, TimerView } from './common-types';
import type { ContactNote, ContactNoteSettings } from '../../shared/contact-notes/contact-note';

/** Service case, plan, removal and placement read models (casework module). */
export interface ServiceCaseRow {
  readonly id: string;
  readonly caseNumber: string;
  readonly status: string;
  readonly programArea: string;
  readonly worker: string;
  readonly supervisor: string;
  readonly openedAt: string;
  readonly focus: string;
  readonly nextDue: { label: string; dueAt: string } | null;
  readonly icwa?: boolean;
  /** Increment 157 (CJAMS My Service Case and ASSIGN CASE columns). */
  readonly subProgramArea?: string | null;
  readonly reportNumber?: string | null;
  readonly headOfHousehold?: string | null;
  readonly closedAt?: string | null;
  readonly jurisdiction?: string | null;
  readonly assignmentType?: 'family' | 'supervisor' | null;
  /** Increment 181 (CJAMS ASSIGN CASE PLACEMENT STATUS and SERVICE LOG STATUS). */
  readonly placementStatus?: 'in-placement' | 'not-in-placement';
  readonly serviceLogStatus?: 'none' | 'open' | 'complete';
  /** Increment 246 (assign inbox TYPE and ASSIGN ADOPTION CASE): the case type and its label. */
  readonly caseType?: string;
  readonly caseLabel?: string;
  /** Increment 276 (GAP3-18, GAP4-23): the program areas of the label, in order, and the combined code. */
  readonly programAreas?: readonly string[];
  readonly programCode?: string;
  /** Increment 284 (ADP4-35, My adoption cases): the start, the planned end and the children's names. */
  readonly serviceStartOn?: string | null;
  readonly plannedEndOn?: string | null;
  readonly childName?: string | null;
}
export interface PlanItem {
  readonly id: string;
  readonly parentId: string | null;
  readonly kind: 'goal' | 'objective' | 'action';
  readonly text: string;
  readonly responsible: string | null;
  readonly beneficiaryPersonIds: string[];
  /** Increment 92 (CJAMS). */
  readonly code?: string | null;
  readonly status?: string | null;
  readonly relatedNeeds?: string[];
  readonly relatedStrengths?: string[];
  readonly responsiblePersonId?: string | null;
  readonly startOn?: string | null;
  readonly endOn?: string | null;
  readonly comments?: string | null;
  /** Increment 132: the row version, sent as If-Match. */
  readonly version: number;
}
/** Increment 236 (B12 plan card): the goals by status. */
export interface PlanProgress {
  readonly total: number;
  readonly achieved: number;
  readonly notAchieved: number;
  readonly inProgress: number;
  readonly percent: number;
}
/** Increment 236 (B12 plans grid): one service plan of the case. */
export interface ServicePlanRow {
  readonly seriesId: string;
  readonly currentVersionId: string;
  readonly versionNo: number;
  readonly status: string;
  readonly name: string | null;
  readonly startOn: string | null;
  readonly endOn: string | null;
  readonly approvedOn: string | null;
  readonly versions: number;
  readonly closed: boolean;
  readonly progress: PlanProgress;
}
/** Increment 236 (B12 plan card History): one event of a plan. */
export interface PlanHistoryRow {
  readonly at: string;
  readonly action: string;
  readonly label: string;
  readonly versionNo: number | null;
  readonly by: string;
  readonly note: string | null;
}
import type {
  Check,
  LivingArrangementView,
  RateCategory,
  RemovalChildCard,
  RemovalView,
} from './removal-types';
export type * from './removal-types';
export interface ServiceCaseView {
  readonly id: string;
  readonly version: number;
  readonly caseNumber: string;
  readonly caseLabel: string;
  /** Sealed after an adoption broke the link (increment 29); shown only with the permission. */
  readonly sealed?: boolean;
  readonly status: string;
  readonly statusLabel: string;
  /** Increment 190 (KIN-41): the header Decision while open (kinship "Accepted"; empty: "In progress"). */
  readonly openDecision?: string;
  readonly stages: readonly { key: string; label: string; terminal: boolean }[];
  readonly programArea: string;
  readonly subProgramArea: string | null;
  /** Increment 276 (GAP3-19): the program areas of the case's label, in order, and the combined code. */
  readonly programAreas?: readonly string[];
  readonly programCode?: string;
  readonly openedAt: string;
  readonly serviceStartOn: string | null;
  /** Increment 284: the adoption case's planned end (the 18th birthday); null for other cases. */
  readonly plannedEndOn?: string | null;
  readonly closedAt: string | null;
  /** Increment 75 (Q63-1): the case's county, and where it comes from (`casework.case-county`). */
  readonly county: string | null;
  readonly countySource: 'children' | 'case';
  readonly reopenCount: number;
  readonly reportId: string | null;
  readonly worker: { id: string; name: string } | null;
  readonly supervisor: { id: string; name: string };
  readonly members: {
    personId: string;
    roles: string[];
    /** Increment 143 (CJAMS Person Role): in-household or other; null when not recorded. */
    personRole?: string | null;
    person: PersonSummary | null;
    /** Identifier types a child in care is missing (increment 25). */
    missingIdentifiers?: string[];
    /** Increment 93: when the worker confirmed the person (CJAMS closure). */
    confirmedAt?: string | null;
  }[];
  /** Tabs the case type shows besides Overview (increment 25). */
  readonly tabs?: string[];
  /** Any child of the case has reason to know under ICWA, and the agency shows the badge. */
  readonly icwa?: boolean;
  readonly plan: {
    id: string;
    /** Increment 132: the row version, sent as If-Match. */
    version: number;
    versionNo: number;
    status: string;
    decisionNote: string | null;
    decidedBy: string | null;
    items: PlanItem[];
    candidacy: FormResponse | null;
    /** Increment 92 (CJAMS plan grid and candidacy). */
    name?: string | null;
    startOn?: string | null;
    endOn?: string | null;
    approvedOn?: string | null;
    candidacies?: {
      childPersonId: string;
      version: number;
      track: string;
      candidate: boolean;
      determinedOn: string;
      criteria: string[];
      ebpReferral: boolean;
      ebpUtilization: string | null;
      ebpReason: string | null;
      familyFirstAttested: boolean;
    }[];
    /** Increment 95 (CJAMS): signatures on this version; the drawn image stays on the server. */
    signatures?: {
      id: string;
      signerType: string;
      personId: string | null;
      name: string;
      signedOn: string;
      method: string;
      drawn: boolean;
      uploadedReference: string | null;
      comments: string | null;
    }[];
    checks: Check[];
    /** Increment 151 (CJAMS versions): persons benefiting, created (the SPLAN name), supervisor signing. */
    beneficiaryPersonIds?: string[];
    createdAt?: string;
    supervisorMaySign?: boolean;
    /** Increment 236 (B12): the plan, Restricted, the card's progress, age reasons, review due. */
    seriesId?: string;
    restricted?: boolean;
    progress?: PlanProgress;
    ageReasons?: Record<string, string>;
    reviewDueOn?: string | null;
  } | null;
  /** Increment 236 (B12 plans grid): every service plan on the case, the latest first. */
  readonly servicePlans?: ServicePlanRow[];
  readonly planVersions: {
    id: string;
    versionNo: number;
    status: string;
    submittedAt: string | null;
    decidedAt: string | null;
    /** Increment 123 (CJAMS plan versions grid). */
    name?: string | null;
    startOn?: string | null;
    endOn?: string | null;
    submittedBy?: string | null;
    decidedBy?: string | null;
    /** Increment 151 (CJAMS Service Plan Versions grid). */
    createdAt?: string;
    beneficiaryPersonIds?: string[];
    signatures?: { id: string; name: string; signerType: string; method: string; signedOn: string }[];
    /** Increment 236 (B12 versions grid): Restricted, the documents and the supervisor's decision. */
    seriesId?: string;
    restricted?: boolean;
    documents?: ('in-home' | 'out-of-home')[];
    approval?: { id: string; version: number } | null;
  }[];
  readonly forms: { candidacy: string; closure: string };
  /** The case type needs an approved Plan of Safe Care (increment 17). */
  readonly safeCarePlan?: boolean;
  readonly closure: FormResponse | null;
  readonly closureChecks: Check[];
  /** Increment 93 (CJAMS): the latest service agreement, the service log and the closure decision. */
  readonly agreement?: ServiceAgreementView | null;
  /** Increment 156 (CJAMS Service Agreement grid): every agreement, newest first. */
  readonly agreements?: ServiceAgreementView[];
  /** Increment 156 (CJAMS DECISION tab): the pending closure the signed-in supervisor may decide. */
  readonly closureApproval?: { id: string; version: number } | null;
  /** Increment 156: whether the agency still asks for the closure record (off by default, as CJAMS). */
  readonly closureRecordRequired?: boolean;
  readonly serviceLogs?: {
    id: string;
    version: number;
    service: string;
    provider: string | null;
    personIds: string[];
    plannedStart: string;
    plannedEnd: string | null;
    actualStart: string | null;
    actualEnd: string | null;
    /** Increment 237 (B13): vendor or agency, and the estimated begin and end. */
    kind?: 'vendor' | 'agency';
    estimatedStart?: string | null;
    estimatedEnd?: string | null;
  }[];
  readonly closureDecision?: string | null;
  /** Increment 120 (CJAMS ASSIGNMENTS). */
  readonly assignments?: import('./cps-types').CaseAssignment[];
  /** Increment 125 (CJAMS Decision history). */
  readonly decisions?: import('./common-types').DecisionHistoryRow[];
  /** Increment 125 (CJAMS Relationship tab). */
  readonly relationships?: {
    personAId: string;
    personBId: string;
    type: string;
    aToB: string;
    bToA: string;
    isCaregiver: boolean;
  }[];
  /** Increment 105 (CJAMS "Related cases"). */
  readonly relatedCases?: import('./cps-types').RelatedReport[];
  /** Increment 104: meetings, consult reviews and visitation logs. */
  readonly records?: import('./cps-types').CaseRecord[];
  /** Increment 103 (CJAMS SUMMARY): the intake the case came from (null without one). */
  readonly intakeSummary?: import('./cps-types').IntakeSummaryView | null;
  /** Increment 173 (CJAMS SEN alert): the Active substance-exposed newborns on the case. */
  readonly senMembers?: { personId: string; name: string }[];
  /** Increment 96 (CJAMS): assessments on the case and the templates it offers. */
  readonly assessments?: import('./casework-assessment-types').CaseAssessmentsView;
  /** Increment 95 (CJAMS): visitation plans for the children. */
  readonly visitationPlans?: {
    id: string;
    version?: number;
    childPersonId: string;
    /** Increment 237: optional; Person Involved (personIds) replaces it. */
    visitor: string | null;
    frequency: string | null;
    location: string | null;
    supervised: boolean;
    establishedOn: string;
    endOn: string | null;
    details: string | null;
    /** Increment 237 (B12). */
    personIds?: string[];
    courtOrdered?: string | null;
    noVisits?: boolean;
    conditions?: string | null;
    conditionsExplanation?: string | null;
    duration?: string | null;
    scheduleExplanation?: string | null;
    locations?: string[];
    childTransport?: string | null;
    childTransportExplanation?: string | null;
    parentTransport?: string | null;
    parentTransportExplanation?: string | null;
  }[];
  /** Increment 237 (OOH-39): children in out-of-home care with no visitation plan. */
  readonly visitationPlanNeeded?: { personId: string; message: string }[];
  readonly removals: RemovalView[];
  /** Increment 226 (OOH-D-9, 21): one card per child for the removal and placement tabs. */
  readonly removalChildren?: RemovalChildCard[];
  /** Increment 226 (OOH-D-25): placement structure key → its read-only rate category. */
  readonly placementRateCategories?: Readonly<Record<string, RateCategory>>;
  /** Increment 242 (B4): reasonable-efforts answers that ask "Reason for not making reasonable efforts*". */
  readonly effortsAskingReason?: readonly string[];
  /** Increment 176: every living arrangement of the case, with or without a removal. */
  readonly livingArrangements?: LivingArrangementView[];
  /** Increment 178 (Case Connect): reports connected besides its own, and their CPS records read through. */
  readonly connectedReportIds?: string[];
  /** Increment 189 (CC-10): the SDM screening of the case's reports. */
  readonly sdmScreenings?: {
    reportId: string;
    reportNumber: string;
    recorded: boolean;
    recommendedDecision: string | null;
    decision: string | null;
    pathway: string | null;
    responseHours: number | null;
    decidedAt: string | null;
    items: { type: string; subtype: string | null }[];
  }[];
  readonly cpsRecords?: {
    contacts: {
      id: string;
      caseNumber: string;
      type: string;
      occurredAt: string;
      location: string | null;
      completed: boolean;
    }[];
    assessments: {
      id: string;
      caseNumber: string;
      type: string;
      result: string | null;
      status: string;
      submittedAt: string | null;
    }[];
  };
  readonly timers: (TimerView & { overdue: boolean })[];
  readonly availableActions: string[];
  readonly isFamilyWorker: boolean;
  readonly history: HistoryEntry[];
  readonly links: { report: string | null };
}

/** A service agreement (increment 93; increment 156: collaterals, case associate, names, approved date). */
export interface ServiceAgreementView {
  readonly id: string;
  readonly version: number;
  readonly agreementOn: string;
  readonly signatureObtained: boolean;
  readonly signedOn: string | null;
  readonly familyMemberIds: string[];
  readonly collateral: string | null;
  readonly collateralIds?: string[];
  readonly caseAssociateId?: string | null;
  readonly caseAssociateName?: string | null;
  readonly workerName?: string | null;
  readonly reason: string;
  readonly status: string;
  readonly decisionNote: string | null;
  readonly decidedByName?: string | null;
  readonly approvedOn?: string | null;
  readonly submittedAt?: string | null;
}

/** A Plan of Safe Care version for a substance-exposed newborn (increment 17). */
export interface SafeCarePlanView {
  id: string;
  childPersonId: string;
  versionNo: number;
  /** Increment 132: the row version, sent as If-Match. */
  version: number;
  status: string;
  decisionNote: string | null;
  pads: FormResponse | null;
  plan: FormResponse | null;
  checks: Check[];
}

/** Contacts on a service case and the monthly caseworker visits (increment 18). */
export interface CaseContactsView {
  /** Increment 150 (CJAMS notes grid): the notes with author, entry, pin and addenda. */
  contacts: (ContactNote & { purpose: string })[];
  settings?: ContactNoteSettings;
  visits: {
    personId: string;
    month: string;
    visitedThisMonth: boolean;
    /** No visit yet and past the agency's alert day (increment 24). */
    alert?: boolean;
    inResidenceThisMonth: boolean;
    lastVisitAt: string | null;
  }[];
}

/** The case program and what changing it needs (increment 19). */
export interface CaseProgramView {
  programArea: string;
  subProgramArea: string | null;
  /** Code table of the sub-programs to change between; empty when the program has none. */
  codeTable: string;
  /** Increment 190 (KIN-40): the CJAMS message above the checklist (empty: none). */
  checklistMessage?: string;
  checks: Check[];
}

/**
 * What the finance sections of a case need (increment 58). The case page passes its ServiceCaseView;
 * the finance case page (Q47-2) passes the finance summary, which has no removals.
 */
export interface FinanceCaseRef {
  readonly id: string;
  readonly caseNumber: string;
  readonly status: string;
  readonly members: readonly {
    personId: string;
    roles: readonly string[];
    person: { givenName: string; familyName: string } | null;
  }[];
  readonly removals?: readonly {
    childPersonId: string;
    placements: readonly {
      id: string;
      status: string;
      startAt: string;
      provider?: { name: string } | null;
    }[];
  }[];
}

/** Increment 235: the permanency plan types live in their own file. */
export type * from './permanency-types';
