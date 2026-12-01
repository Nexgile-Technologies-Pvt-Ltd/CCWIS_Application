import type { FormResponse } from '@ccwis/engine-forms';

/** Increment 189 (GAP-14): the provider ID, guardians, entered by and history of the disclosure. */
export interface DisclosureInfo {
  providerId: string | null;
  providerName: string | null;
  /** Increment 270 (GAP2-8): with each guardian's relationship to the child, from the application. */
  guardians: {
    position: string;
    name: string | null;
    birthDate: string | null;
    relationship?: string | null;
  }[];
  enteredBy: string | null;
  /** The checklist waiting for the supervisor (the step page's decision box). */
  pending?: { readonly id: string; readonly version: number; readonly submittedBy: string } | null;
  history: { at: string; by: string | null; event: string; note: string | null }[];
}

export interface GapCheck {
  key: string;
  label: string;
  met: boolean;
  detail: string;
}

/** Increment 270 (GAP2-19, GAP3-9): a closing checklist item. */
export interface GapClosingCheck extends GapCheck {
  /** Marked * (required to save). */
  required?: boolean;
  /** The worker ticks it (the home study); the others come from the records. */
  manual?: boolean;
  /** Not met yet; saving the checklist ends the open records. */
  endsOnSave?: boolean;
}

/** Increment 270 (GAP2-8): a disclosure item the system answers from the records. */
export interface GapDerivedItem {
  key: string;
  value: 'yes' | 'no';
  detail: string;
}

/** Increment 268: the guardianship planning steps, in the order of `casework.gap-step-order`. */
export type GapStepKey =
  'application' | 'agreement' | 'disclosure' | 'closing' | 'subsidy-rate' | 'annual-review' | 'suspension';

export type GapStepStatus =
  'not-started' | 'in-progress' | 'review' | 'returned' | 'approved' | 'saved' | 'not-available';

export interface GapStep {
  readonly key: GapStepKey;
  readonly order: number;
  readonly label: string;
  readonly status: GapStepStatus;
  readonly available: boolean;
  readonly locked: boolean;
  readonly lockedReason: string | null;
}

/** `GET casework/guardianships/:gid/steps` (increment 268): the steps and the page's rail. */
export interface GapStepsView {
  readonly guardianshipId: string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly status: string;
  /** Increment 276 (GAP3-18…3-20): the day the guardianship became active (absent or null: not active). */
  readonly activeOn?: string | null;
  readonly steps: readonly GapStep[];
  readonly rail: {
    readonly child: {
      readonly name: string;
      readonly personNumber: string | null;
      readonly birthDate: string | null;
      readonly sex: string | null;
      readonly age: number | null;
      readonly turns18On: string | null;
    } | null;
    readonly planApprovedOn: string | null;
    readonly withGuardianSince: string | null;
    readonly monthsWithGuardian: number | null;
    readonly monthsRequired: number;
    readonly courtOrderOn: string | null;
    /** Increment 274: the guardianship agreement's status and dates (null until one is drafted). */
    readonly agreement?: {
      readonly id: string;
      readonly status: string;
      readonly startOn: string | null;
      readonly endOn: string | null;
      readonly agreementType: string | null;
    } | null;
    readonly pending: readonly {
      step: GapStepKey;
      label: string;
      submittedAt: string;
      assignedTo: string | null;
    }[];
    readonly activity: readonly { at: string; step: GapStepKey; event: string; by: string | null }[];
    /** Increment 269: the supervisor's decisions on the steps, newest first. */
    readonly decisions?: readonly {
      step: GapStepKey;
      label: string;
      outcome: 'approved' | 'denied';
      at: string;
      by: string | null;
      note: string | null;
    }[];
  };
}

/** Increment 269 (GAP1-18): one guardian of the application's identity block. */
export interface GapGuardian {
  readonly position: 'primary' | 'secondary';
  readonly providerRefId: string;
  readonly providerId: string;
  readonly providerName: string;
  readonly address: string | null;
  readonly county: string | null;
  readonly name: string | null;
  readonly birthDate: string | null;
  readonly ssnLast4: string | null;
}

export type GapSigner = 'primary' | 'secondary' | 'director';
export interface GapSignature {
  readonly method: 'typed' | 'drawn';
  readonly typedName: string;
  readonly dataUrl: string | null;
  readonly capturedAt: string;
  readonly capturedBy: string;
}

/** Increment 269: the Application step's guardians, signatures, documents rule and history. */
export interface GapApplicationInfo {
  readonly identity: {
    readonly source: 'chosen' | 'placement' | null;
    readonly placement: { readonly structure: string | null; readonly allowed: boolean } | null;
    readonly primary: GapGuardian | null;
    readonly secondary: GapGuardian | null;
  };
  readonly signatures: Partial<Record<GapSigner, GapSignature>>;
  readonly updatedBy: string | null;
  readonly documentsOpen: boolean;
  readonly searchRemovalId: string | null;
  readonly pending: { readonly id: string; readonly version: number; readonly submittedBy: string } | null;
  readonly history: readonly {
    readonly id: string;
    readonly requestedAt: string;
    readonly requestedBy: string | null;
    /** pending | approved | returned | cancelled */
    readonly status: string;
    readonly decidedAt: string | null;
    readonly decidedBy: string | null;
    readonly note: string | null;
  }[];
}

/** A guardianship on a service case (`GET casework/cases/:id/guardianships`). */
export interface GuardianshipView {
  id: string;
  version: number;
  childPersonId: string;
  status: string;
  guardianProviderId: string | null;
  applicationOn: string | null;
  homeStudyOn: string | null;
  disclosureOn: string | null;
  finalisedOn: string | null;
  withdrawnReason: string | null;
  maritalStatus: string | null;
  relationship: string[];
  jurisdiction: string | null;
  checks: GapCheck[];
  /** Increment 189 (GAP-14). */
  disclosureInfo?: DisclosureInfo;
  /** Increment 178: the application, disclosure and closing checklists. */
  documents?: {
    application: { status: string; answers: FormResponse | null };
    disclosure: {
      status: string;
      answers: FormResponse | null;
      /** Increment 270: items 1-5 from the records, and what a new checklist starts with. */
      derived?: GapDerivedItem[];
      prefill?: { disclosureOn: string; planningMeetingOn: string | null; successorGuardian: string | null };
    };
    closing: { completedOn: string | null; homeStudyConfirmed?: boolean; checks: GapClosingCheck[] };
  };
  /** Increment 268: the planning steps with their status and lock. */
  steps?: GapStep[];
  /** Increment 269: the application's guardians, signatures, documents rule and history. */
  applicationInfo?: GapApplicationInfo;
  secondaryProviderId?: string | null;
}
