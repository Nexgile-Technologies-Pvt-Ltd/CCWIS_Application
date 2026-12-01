import type { FormResponse } from '@ccwis/engine-forms';
import type { Check } from './casework-types';

/** An adoption of a child in care up to finalisation (increment 21). */
export interface AdoptionView {
  /** Increment 178: the CJAMS planning steps and the TPR recommendation items from the records. */
  readonly planning?: import('@ccwis/engine-forms').FormResponse | null;
  readonly tprRecommendation?: { key: string; label: string; met: boolean; detail: string }[];
  id: string;
  version: number;
  childPersonId: string;
  status: string;
  diligentSearchOn: string | null;
  matchingReviewOn: string | null;
  recruitment: string[];
  adoptiveProviderId: string | null;
  homeStudyApprovedOn: string | null;
  selectedOn: string | null;
  disclosureStatus: string;
  disclosureNote: string | null;
  disclosure: FormResponse | null;
  finalisedOn: string | null;
  withdrawnReason: string | null;
  /** Adoptive family facts for AFCARS (h) (increment 38). */
  adoptiveMaritalStatus?: string | null;
  adoptiveRelationship?: string[];
  adoptionJurisdiction?: string | null;
  /** Break the link (increment 29). */
  breakStatus: string;
  breakCourtOrderOn: string | null;
  adoptiveGivenName: string | null;
  adoptiveFamilyName: string | null;
  breakNote: string | null;
  /** Increment 189 (ADP-29): Date Agreement Signed, as the worker recorded it. */
  breakAgreementSignedOn?: string | null;
  /** Increment 189 (ADP-29): what the CJAMS Break the Link screen fills in. */
  breakLinkDetails?: {
    tprParent1On: string | null;
    tprParent2On: string | null;
    agreementSignedOn: string | null;
    placement: {
      providerId: string;
      setting: string;
      status: string;
      beginOn: string | null;
      endOn: string | null;
      removalStartOn: string | null;
      removalEndOn: string | null;
    } | null;
  } | null;
  checks: { match: Check[]; place: Check[]; finalise: Check[]; breakLink: Check[] };
}

/** Increment 280: one stop of the adoption planning page (`casework.adoption-stop-order`). */
export interface AdoptionStop {
  readonly key: string;
  readonly order: number;
  readonly label: string;
  readonly done: boolean;
  readonly locked: boolean;
  /** The stops to complete first, by label. */
  readonly waitingFor: readonly string[];
}

/** Increment 280: a TPR recommendation item from the records (all four are required). */
export interface TprItem {
  readonly key: string;
  readonly label: string;
  readonly met: boolean;
  readonly detail: string;
  readonly required: boolean;
  readonly message: string;
}

/** Increment 280: `GET /casework/adoptions/:id/stepper`, the adoption planning page. */
export interface AdoptionStepperView {
  readonly id: string;
  readonly version: number;
  readonly caseId: string;
  readonly caseNumber: string;
  readonly childPersonId: string;
  readonly status: string;
  readonly disclosureStatus: string;
  readonly breakStatus: string;
  readonly finalisedOn: string | null;
  readonly canWork: boolean;
  readonly stops: readonly AdoptionStop[];
  readonly tprRecommendation: {
    readonly saved: boolean;
    readonly savedAt: string | null;
    readonly savedByName: string | null;
    readonly answers: {
      readonly inCare15of22?: boolean;
      readonly parentUnknown?: boolean;
      readonly recommendationReason?: string;
    } | null;
    readonly items: readonly TprItem[];
  };
  readonly unknownParentPersonId: string | null;
  readonly parents: readonly {
    readonly personId: string;
    readonly name: string;
    readonly unknown: boolean;
    readonly rights: {
      readonly status: string;
      readonly effectiveOn: string | null;
      readonly appealed: boolean;
    } | null;
  }[];
  readonly legallyFree: boolean;
  readonly legallyFreeOn: string | null;
  readonly placement: {
    readonly providerName: string | null;
    readonly preAdoptive: boolean;
    readonly startOn: string;
    readonly months: number;
  } | null;
  readonly pendingApprovals: readonly {
    readonly kind: string;
    readonly label: string;
    readonly stop: string;
  }[];
  readonly extraSteps: readonly { readonly key: string; readonly label: string; readonly on: boolean }[];
  /** Increment 281: the adoption planning stop's sub-steps and the planning approval. */
  readonly planning?: AdoptionPlanningView;
  /** Increment 282: the adoption subsidy agreement in brief (the rail), null before it is drafted. */
  readonly subsidy?: {
    readonly id: string;
    readonly status: string;
    readonly agreementType: string | null;
    readonly startOn: string | null;
    readonly endOn: string | null;
  } | null;
  /** Increment 283: the Break the link stop (one view for the worker and the supervisor, D10). */
  readonly breakLink?: BreakLinkView;
}

/** Increment 281: one sub-step of the adoption planning stop (`casework.adoption-planning-complete`). */
export interface PlanningSubStep {
  readonly key: string;
  readonly order: number;
  readonly label: string;
  /** The planning cannot be submitted until it is complete. */
  readonly required: boolean;
  readonly complete: boolean;
}

/** Increment 281 (ADP2-30, ADP3-12): the child's IV-E applicable child assessment. */
export interface AcaStatusView {
  readonly id: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly decision: string | null;
  readonly decisionLabel: string | null;
  readonly approvedBy: string | null;
  readonly approvedByName: string | null;
  readonly approvedAt: string | null;
}

/** Increment 281: the adoption planning stop (ADP1-35…ADP3-19). */
export interface AdoptionPlanningView {
  readonly answers: FormResponse;
  readonly disclosure: FormResponse | null;
  readonly disclosureMissing: number;
  readonly subSteps: readonly PlanningSubStep[];
  /** The notices that apply, inline (D15). */
  readonly notices: readonly { readonly key: string; readonly message: string }[];
  readonly aca: AcaStatusView | null;
  /** The footer: Approval status, Submitted by and on, Approved by and on. */
  readonly approval: {
    readonly status: string;
    readonly submittedByName: string | null;
    readonly submittedAt: string | null;
    readonly decidedByName: string | null;
    readonly decidedAt: string | null;
    readonly note: string | null;
  };
  /** The worker may change the planning (not with the supervisor, not approved). */
  readonly editable: boolean;
  /** The approval this reader may decide on the page (the supervisor it waits for). */
  readonly decision: { readonly id: string; readonly version: number } | null;
}

/** Increment 281 (ADP1-39): a provider search result, one row per placement structure. */
export interface TieProvider {
  readonly providerId: string;
  readonly externalId: string;
  readonly name: string;
  readonly vacancy: number;
  readonly placementStructure: string | null;
  readonly category: string | null;
}

/** Increment 283 (ADP4-24): one row of the Break the link record grid. */
export interface BreakLinkRecord {
  readonly planBeginOn: string | null;
  readonly legallyFree: boolean;
  readonly placement: boolean;
  readonly agreement: boolean;
  readonly finalized: boolean;
  readonly caseCreatedOn: string | null;
  readonly status: string;
  readonly statusLabel: string;
}

/** Increment 283 (ADP4-23…ADP4-34): GET /casework/adoptions/:id/break-link, and the stepper's breakLink. */
export interface BreakLinkView {
  readonly planBeginOn: string | null;
  readonly planningStatus: string;
  readonly legallyFree: {
    readonly met: boolean;
    readonly tprParent1On: string | null;
    readonly tprParent2On: string | null;
  };
  readonly placement: {
    readonly met: boolean;
    readonly providerName: string | null;
    readonly setting: string | null;
    readonly beginOn: string | null;
    readonly endOn: string | null;
    readonly approvalStatus: string | null;
    readonly removalStartOn: string | null;
    readonly removalEndOn: string | null;
  };
  readonly agreement: {
    readonly met: boolean;
    readonly signedOn: string | null;
    readonly fromSubsidy: boolean;
  };
  readonly finalization: {
    readonly met: boolean;
    readonly enabled: boolean;
    readonly finalizationOn: string | null;
  };
  readonly courtOrderOn: string | null;
  readonly status: string;
  readonly statusLabel: string;
  readonly note: string | null;
  readonly submittedByName: string | null;
  readonly submittedAt: string | null;
  readonly decidedByName: string | null;
  readonly decidedAt: string | null;
  readonly checks: readonly { key: string; label: string; met: boolean; detail: string }[];
  readonly locked: boolean;
  readonly waitingFor: readonly string[];
  readonly editable: boolean;
  readonly decision: { readonly id: string; readonly version: number } | null;
  readonly canCreateCase: boolean;
  readonly newName: { readonly givenName: string; readonly familyName: string } | null;
  readonly adoptionCase: {
    readonly id: string;
    readonly caseNumber: string;
    readonly createdOn: string | null;
  } | null;
  readonly records: readonly BreakLinkRecord[];
}

/** Increment 283 (ADP4-30): one row of the Route case grid. */
export interface RouteCaseWorker {
  readonly id: string;
  readonly displayName: string;
  readonly workerType: string;
  readonly unit: string | null;
  readonly caseLoad: number;
  readonly totalCases: number;
  readonly available: boolean;
  readonly zipCode: string | null;
}
