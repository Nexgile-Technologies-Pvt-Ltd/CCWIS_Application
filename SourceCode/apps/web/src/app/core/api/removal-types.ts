import type { PersonSummary } from './common-types';

/** Removal, placement and living arrangement read models (casework; increments 8, 176). */
export interface Check {
  readonly key: string;
  readonly label: string;
  readonly met: boolean;
  readonly detail: string;
  /** Increment 176: shown, but the step goes ahead without it (an agency setting). */
  readonly advisory?: boolean;
}
export interface Provider {
  readonly id: string;
  readonly externalId: string;
  readonly name: string;
  readonly type: string;
  readonly licenceStatus: string;
  readonly capacity: number;
  readonly county: string | null;
  /** Increment 183: the provider's address as one line; null when the provider product sends none. */
  readonly address?: string | null;
  /** A kinship home (increment 67). */
  readonly kin?: boolean;
}
/** Increment 226 (OOH-D-25): a placement's read-only rate category (`casework.placement-rate-category`). */
export interface RateCategory {
  readonly category: string;
  readonly label: string;
  /** day | month: the board rate is paid per day or per month. */
  readonly period: string;
}
/** Increment 226 (OOH-D-8, OOH-D-9): a child's latest safety recommendation. */
export interface SafetyRecommendation {
  /** unsafe | conditionally-safe | safe (`casework.safety-recommendation`). */
  readonly recommendation: string;
  /** "Unsafe", "Conditionally safe", "Safe". */
  readonly label: string;
  /** It meets the removal's unsafe-decision prerequisite. */
  readonly unsafe: boolean;
  /** case: a completed safety assessment on this service case; cps: the CPS case it came from. */
  readonly source: 'case' | 'cps';
  readonly assessmentId: string | null;
  /** YYYY-MM-DD the supervisor accepted it (or it was completed); null for the CPS source. */
  readonly decidedOn: string | null;
}
/** Increment 226 (OOH-D-9, OOH-D-21): one child card on the removal and placement tabs. */
export interface RemovalChildCard {
  readonly personId: string;
  /** Person ID, date of birth and gender come from here. */
  readonly child: PersonSummary | null;
  readonly safetyRecommendation: SafetyRecommendation | null;
  /** The current removal's date and time; null shows "Not removed". */
  readonly removalDate: string | null;
  /** The current removal (submitted, in care or exit requested); null when not removed. */
  readonly removal: { readonly id: string; readonly status: string; readonly statusLabel: string } | null;
  /** The removal is approved: a placement may be added (OOH-D-20). */
  readonly inCare: boolean;
  /** The open placement of the current removal, for the Placement Status column. */
  readonly placement: {
    readonly id: string;
    readonly status: string;
    readonly statusLabel: string;
    readonly providerName: string | null;
    readonly startAt: string;
  } | null;
}
export type YesNo = 'yes' | 'no';
/** Increment 176: the CJAMS Add Provider fields. */
export interface PlacementDetails {
  referralSentOn?: string;
  description?: string;
  responseAccepted?: YesNo;
  declineReason?: string;
  responseComments?: string;
  structure?: string;
  relationshipToChild?: string;
  luggage?: { had: YesNo; newPurchased?: YesNo; comments?: string };
  /** Increment 243 (B6): placed with a provider outside his/her jurisdiction. */
  outsideJurisdiction?: boolean;
}
export interface PlacementView {
  readonly id: string;
  /** Increment 176: the row version, sent as If-Match on an edit. */
  readonly version?: number;
  readonly status: string;
  readonly statusLabel: string;
  /** Increment 176: an exit, edit or void waiting for the supervisor. */
  readonly pendingAction?: 'exit' | 'edit' | 'void' | null;
  readonly provider: Provider | null;
  /** Increment 226 (OOH-D-33): the grid's Name and Address (the provider's). */
  readonly name?: string | null;
  readonly address?: string | null;
  /** Increment 226 (OOH-D-25): from the placement structure; null when it has no board rate. */
  readonly rateCategory?: RateCategory | null;
  readonly setting: string;
  readonly location?: string | null;
  readonly jurisdiction?: string | null;
  readonly startAt: string;
  readonly endAt: string | null;
  readonly endReason: string | null;
  readonly justification: string | null;
  readonly decisionNote: string | null;
  readonly details?: PlacementDetails;
  readonly exit?: PlacementExitView | null;
  readonly voidReason?: string | null;
}
/** Increment 266: a placement's exit, with the luggage answer and least restrictive explanation. */
export interface PlacementExitView {
  readonly at: string | null;
  readonly type: string;
  readonly reason: string | null;
  readonly comments: string | null;
  readonly luggage?: { had: 'yes' | 'no'; comments?: string } | null;
  readonly justification?: string | null;
}
/** Increment 266: GET casework/placements/:id/exit-options. */
export interface PlacementExitOptions {
  readonly types: readonly {
    key: string;
    endsRemoval: boolean;
    confirm: boolean;
    reasons: readonly string[];
  }[];
  readonly today: string;
  readonly earliestOn: string;
  readonly agreementStartOn: string | null;
  readonly justification: string | null;
}
export interface DisabilityDetail {
  permanentlyDisabled?: boolean;
  startDateUnknown?: boolean;
  status: 'existing' | 'previous' | 'does-not-apply';
  startOn?: string;
  endOn?: string;
  evaluatedOn?: string;
  evaluator?: string;
  hygiene?: string;
  specialNeeds?: string;
  comments?: string;
}
/** Increment 176: the CJAMS Child Removal form parts. */
export interface RemovalCjams {
  placedOnEntry?: string | null;
  circumstanceAnswers?: Record<string, 'applies' | 'does-not-apply'>;
  removedFrom?: {
    primaryCaregiverPersonId?: string | null;
    primaryAddress?: string;
    primaryAddressVerified?: boolean;
    childAddressSameAsPrimary?: YesNo;
    secondaryCaregiverPersonId?: string | null;
    secondaryAddress?: string;
    secondaryAddressVerified?: boolean;
    physicalAddress?: string;
    physicalAddressVerified?: boolean;
  };
  efforts?: {
    factor?: string;
    reasonableEfforts?: string;
    noEffortsReason?: string;
    /** Increment 242 (B4): Factors at Removal (text), the efforts made (multi-select) and the reason none could be. */
    factors?: string;
    made?: string[];
    reasonNotMade?: string;
  };
  justification?: string | null;
  disability?: {
    /** Increment 242 (B4): code table disability-diagnosed; yes / no / unknown before it. */
    diagnosed?: string;
    conditions: Record<string, 'yes' | 'no' | 'unknown'>;
    details: Record<string, DisabilityDetail>;
  } | null;
  shelterAuthorization?: { completed: YesNo; completedBy?: 'manual' | 'system' } | null;
}
/** Increment 176: the CJAMS Living Arrangement fields. */
export interface ArrangementDetails {
  relationshipToChild?: string;
  caregiver1?: string;
  caregiver2?: string;
  address?: {
    line1: string;
    line2?: string;
    city?: string;
    state: string;
    county: string;
    zip: string;
    homePhone?: string;
    workPhone?: string;
  };
  comments?: string;
  luggage?: { had: YesNo; newPurchased?: YesNo; comments?: string };
  hospitalization?: {
    hospitalName: string;
    /** Increment 229 (B7): "Hospital Phone Number" is optional. */
    phone?: string;
    room?: string;
    roomPhone?: string;
    address?: string;
    /** Increment 184 (OOH-51): the hospital address in parts. */
    hospitalAddress?: { line1?: string; city?: string; state?: string; county?: string; zip?: string };
    /** Increment 184: the derived Type of Hospitalization (code table hospitalization-type), set by the server. */
    type?: string;
    erVisit?: YesNo;
    erStartAt?: string;
    inpatientAdmission?: YesNo;
    admittedOn?: string;
    reason: string;
    reasonDetails?: string;
    daysMedicalNecessity?: number;
    overstay: YesNo;
    overstayStartOn?: string;
    overstayReason?: string;
    discharged?: YesNo;
    dischargedOn?: string;
    dischargeRecommendation?: string;
    placementAfterDischarge?: string;
    dischargeDiagnoses?: string;
    dischargePlan?: string;
  };
}
export interface LivingArrangementView {
  id: string;
  /** Increment 132: the row version, sent as If-Match. */
  version: number;
  /** Increment 176: the removal it belongs to; empty when the child is not in care. */
  removalId?: string | null;
  childPersonId?: string | null;
  type: string;
  startAt: string;
  endAt: string | null;
  note: string | null;
  reportedAt: string | null;
  reportReference: string | null;
  /** active, submitted (waiting for the supervisor) or returned (increment 27). */
  status?: string;
  statusLabel?: string;
  decisionNote?: string | null;
  primaryCaregiverPersonId?: string | null;
  secondaryCaregiverPersonId?: string | null;
  details?: ArrangementDetails;
  /**
   * Increment 226 (OOH-D-43): the grid's Name, Address and phone: the hospital for a
   * hospitalization, else the first caregiver and the home address.
   */
  name?: string | null;
  address?: string | null;
  phone?: string | null;
  overstayDays?: number | null;
  /** Increment 184 (OOH-51): the CJAMS Total length of stay, in days. */
  lengthOfStayDays?: number | null;
}
export interface RemovalView extends RemovalCjams {
  readonly id: string;
  /** AFCARS removal facts (increment 34). */
  readonly environmentAtRemoval?: string | null;
  readonly trafficking?: {
    before: string | null;
    beforeReportedOn: string | null;
    inCare: string | null;
    inCareReportDates: string[];
  };
  readonly version: number;
  readonly episodeNo: number;
  readonly status: string;
  readonly statusLabel: string;
  readonly child: PersonSummary | null;
  readonly childPersonId: string;
  readonly removedAt: string;
  readonly manner: string;
  readonly reasons: string[];
  readonly caretakerStructure: string | null;
  readonly legalCustody: string;
  readonly circumstances: string;
  /** Shelter care findings from the court order (increment 26). */
  readonly courtShelter?: {
    orderedOn: string;
    contraryToWelfare: boolean | null;
    reasonableEfforts: boolean | null;
  } | null;
  /** The 15-of-22-months rule while the child is in care (increment 26). */
  readonly tprTimeline?: {
    monthsInCare: number;
    thresholdMonths: number;
    windowMonths: number;
    reached: boolean;
    date: string;
    petitionFiled: boolean;
    /** Q26-2: the exception recorded on the approved permanency plan. */
    exception: { code: string; reason: string | null } | null;
  } | null;
  readonly shelterHearing: {
    on: string;
    contraryToWelfare: boolean | null;
    removalNecessary: boolean | null;
    reasonableEfforts: boolean | null;
  } | null;
  readonly decisionNote: string | null;
  readonly decidedBy: string | null;
  readonly exit: { at: string; reason: string | null; note: string | null } | null;
  readonly noUnsafeReason: string | null;
  readonly checks: Check[];
  readonly placements: PlacementView[];
  readonly livingArrangements: LivingArrangementView[];
}
