import type { FormResponse } from '@ccwis/engine-forms';

/** Increment 274: who signs a subsidy agreement (guardian one, guardian two, the director or designee). */
export type AgreementSigner = 'signer1' | 'signer2' | 'director';

/** A saved signature: drawn on the pad (PNG) or typed (D-1), with when and by whom it was captured. */
export interface AgreementSignature {
  readonly method?: 'drawn' | 'typed';
  readonly dataUrl?: string;
  readonly typedName?: string;
  readonly capturedAt: string;
  readonly capturedBy: string;
}

/** What a save sends for a signer: a drawing, a typed name, or null to clear it. */
export type AgreementSignatureInput =
  | { readonly method: 'drawn'; readonly dataUrl: string }
  | { readonly method: 'typed'; readonly typedName: string }
  | null;

export interface AgreementCheck {
  readonly key: string;
  readonly label: string;
  readonly met: boolean;
  readonly detail: string;
}

/** One guardianship agreement (`GET finance/cases/:caseId/subsidy-agreements`, increment 274). */
export interface SubsidyAgreementRow {
  readonly id: string;
  readonly version: number;
  readonly childPersonId: string;
  readonly program: 'guardianship' | 'adoption';
  /** incomplete | review | approved | denied | ended */
  readonly status: string;
  readonly agreementType: string | null;
  readonly startOn: string | null;
  readonly endOn: string | null;
  readonly signer1SignedOn: string | null;
  readonly signer2SignedOn: string | null;
  readonly directorSignedOn: string | null;
  readonly signatures: Partial<Record<AgreementSigner, AgreementSignature>>;
  readonly signedDocumentUploaded: boolean;
  readonly checklistAnswers: FormResponse;
  readonly iveDeterminationId: string | null;
  /** Who is paid: provider 1 (primary) and provider 2 (secondary), set from the guardians. */
  readonly payees?: readonly AgreementPayee[];
  readonly submittedAt: string | null;
  readonly submittedByName: string | null;
  readonly decidedAt: string | null;
  readonly decidedByName: string | null;
  readonly decisionNote: string | null;
  readonly updatedAt: string;
  readonly updatedByName: string | null;
  /** The completion criteria: the submit guards, met or not. */
  readonly checks: readonly AgreementCheck[];
  /** The pending approval the signed-in supervisor may decide on the step. */
  readonly approval: { readonly id: string; readonly version: number } | null;
}

export interface AgreementPayee {
  readonly position: number;
  readonly id: string;
  readonly providerId: string;
  readonly name: string;
}

export interface SubsidyAgreementList {
  readonly caseId: string;
  readonly program: string;
  /** The program's agreement types (`finance.subsidy-agreement-type`). */
  readonly types: readonly string[];
  /** The signed-in user is the family worker who may draft and send. */
  readonly canEdit: boolean;
  readonly agreements: readonly SubsidyAgreementRow[];
}

/** What a save of the agreement sends. */
export interface AgreementTerms {
  agreementType: string | null;
  signer1SignedOn: string | null;
  signer2SignedOn: string | null;
  directorSignedOn: string | null;
  signedDocumentUploaded: boolean;
  checklistAnswers: Record<string, string | number | boolean | null>;
  signatures?: Partial<Record<AgreementSigner, AgreementSignatureInput>>;
}
