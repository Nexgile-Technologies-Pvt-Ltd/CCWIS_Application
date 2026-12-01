import type {
  AgreementCheck,
  AgreementSignature,
  AgreementSignatureInput,
  AgreementSigner,
} from './subsidy-agreement-types';

/** Increment 282: an adoptive family's provider with its two caregivers (adoptive parents 1 and 2). */
export interface AdoptiveProvider {
  readonly id: string;
  readonly providerId: string;
  readonly name: string;
  readonly caregiver1: string | null;
  readonly caregiver2: string | null;
}

/** One adoption subsidy agreement (`GET finance/cases/:caseId/adoption-subsidy-agreements`). */
export interface AdoptionAgreementRow {
  readonly id: string;
  readonly version: number;
  readonly childPersonId: string;
  /** incomplete | review | approved | denied | ended */
  readonly status: string;
  readonly agreementType: string | null;
  readonly startOn: string | null;
  readonly endOn: string | null;
  readonly underAppeal: boolean;
  readonly offered: boolean;
  readonly offerAcceptedOn: string | null;
  readonly provider1: AdoptiveProvider | null;
  readonly provider2: AdoptiveProvider | null;
  readonly parent1: string | null;
  readonly parent2: string | null;
  readonly provider2Id: string | null;
  readonly singleParent: boolean;
  readonly signer1SignedOn: string | null;
  readonly signer2SignedOn: string | null;
  readonly directorSignedOn: string | null;
  readonly signatures: Partial<Record<AgreementSigner, AgreementSignature>>;
  readonly onlyIfSubsidyPaid: boolean | null;
  readonly medicalOnly: boolean;
  readonly comments: string | null;
  readonly placedFrom: string | null;
  readonly placedBy: string | null;
  readonly iveDeterminationId: string | null;
  readonly originCaseId: string | null;
  readonly submittedAt: string | null;
  readonly submittedByName: string | null;
  readonly decidedAt: string | null;
  readonly decidedByName: string | null;
  readonly decisionNote: string | null;
  readonly updatedAt: string;
  readonly updatedByName: string | null;
  readonly checks: readonly AgreementCheck[];
  readonly approval: { readonly id: string; readonly version: number } | null;
}

export interface AdoptionAgreementList {
  readonly caseId: string;
  readonly childPersonId: string;
  readonly adoptionId: string | null;
  readonly types: readonly string[];
  readonly canEdit: boolean;
  readonly defaults: {
    readonly startOn: string;
    readonly endOn: string | null;
    readonly provider: AdoptiveProvider | null;
  };
  readonly agreements: readonly AdoptionAgreementRow[];
}

/** What a save of the adoption agreement sends (ADP3-23…3-30). */
export interface AdoptionAgreementTerms {
  agreementType: string | null;
  startOn: string | null;
  underAppeal: boolean;
  offered: boolean;
  offerAcceptedOn: string | null;
  provider1RefId: string | null;
  provider2RefId: string | null;
  singleParent: boolean;
  signer1SignedOn: string | null;
  signer2SignedOn: string | null;
  directorSignedOn: string | null;
  onlyIfSubsidyPaid: boolean | null;
  medicalOnly: boolean;
  comments: string | null;
  placedFrom: string | null;
  placedBy: string | null;
  signatures?: Partial<Record<AgreementSigner, AgreementSignatureInput>>;
}
