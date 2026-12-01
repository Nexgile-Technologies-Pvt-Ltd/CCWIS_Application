/** Increment 229 (spec part B, B7 "Health Passport"): one answer for a placement or living arrangement. */
export interface HealthPassportView {
  readonly id: string;
  readonly childPersonId: string;
  readonly subjectType: 'casework.placement' | 'casework.living-arrangement';
  readonly subjectId: string;
  readonly provided: 'yes' | 'no';
  readonly providedOn: string;
  readonly recordedAt: string;
}

export interface HealthPassportBody {
  readonly childPersonId: string;
  readonly subjectType: HealthPassportView['subjectType'];
  readonly subjectId: string;
  readonly provided: 'yes' | 'no';
  readonly providedOn: string;
}

/** Increment 229 (OOH-D-47): the decide endpoint's answer, with the handler's information message. */
export interface ApprovalDecisionResult {
  readonly id: string;
  readonly status: string;
  readonly message?: string;
  readonly link?: { readonly path: string; readonly query?: Readonly<Record<string, string>> };
  /** Increment 249: the handler's own success toast (a purchase authorization's next status). */
  readonly toast?: string;
}
