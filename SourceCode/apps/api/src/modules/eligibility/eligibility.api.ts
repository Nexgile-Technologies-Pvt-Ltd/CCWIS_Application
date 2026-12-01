import type { Tx } from '../../infrastructure/unit-of-work.js';

/** Public contract of the `eligibility` module (Title IV-E; increment 13). */
export const IVE_RECORD = 'eligibility.ive-determination';
export const IVE_WORKFLOW = 'ive.foster-care-determination';
export const IVE_WORKSHEET_FORM = 'ive.worksheet';
export const IVE_TABLES = {
  needStandard: 'ive.afdc-need-standard',
  parameters: 'ive.parameters',
  outcome: 'ive.foster-care-outcome',
  // Increment 160: deemed income (1996 AFDC rules).
  incomeRules: 'ive.afdc-income-rules',
  memberTreatment: 'ive.afdc-member-treatment',
  incomeFrequency: 'ive.income-frequency',
  // Increment 170: CJAMS fidelity.
  settings: 'ive.settings',
  redeterminationOutcome: 'ive.redetermination-outcome',
  reviewPeriods: 'ive.review-periods',
  vpaType: 'ive.vpa-type',
  // Increment 188 (IVE-FC-33): which months of the first period are claimable.
  monthlyClaiming: 'ive.monthly-claiming',
} as const;
/** Increment 171: IV-E adoption and guardianship assistance (FD 12, FD 13). */
export const ASSISTANCE_RECORD = 'eligibility.assistance-determination';
export const ASSISTANCE_WORKFLOW = 'ive.assistance-determination';
export const ASSISTANCE_TABLES = {
  applicableAge: 'ive.applicable-child-age',
  applicability: 'ive.aca-applicability',
  adoptionOutcome: 'ive.adoption-outcome',
  gapOutcome: 'ive.gap-outcome',
  redeterminationOutcome: 'ive.assistance-redetermination-outcome',
  settings: 'ive.assistance-settings',
} as const;
export const ASSISTANCE_FORMS = {
  aca: 'ive.aca',
  acaDecision: 'ive.aca-decision',
  adoption: 'ive.adoption-worksheet',
  guardianship: 'ive.gap-worksheet',
  redetermination: 'ive.assistance-redetermination',
} as const;
/** Increment 170: the redetermination worksheet (Legal, Placement, Other criteria of a review period). */
export const IVE_REDETERMINATION_FORM = 'ive.redetermination';

/** Which fund pays for a child's care: Title IV-E when an approved determination says reimbursable. */
export interface IveFunding {
  /**
   * Increment 188 (IVE-FC-33): with `month` (`YYYY-MM` or a date in it), the month's claimability —
   * a month before the court finding was made is paid by the state although the child is eligible.
   */
  fundingFor(tx: Tx, removalEpisodeId: string, month?: string): Promise<'title-iv-e' | 'state'>;
}
export const IVE_FUNDING = Symbol('IVE_FUNDING');

/** Increment 273 (Q8): what the subsidy payment run asks about one agreement's IV-E determination. */
export interface SubsidyIveQuery {
  readonly agreementId: string;
  readonly childPersonId: string;
  /** guardianship | adoption */
  readonly program: string;
  /** The determination the agreement links (`subsidy_agreement.ive_determination_id`), when set. */
  readonly iveDeterminationId: string | null;
}

/**
 * Increment 273 (Q8): which subsidy agreements have an approved, eligible (reimbursable) Title IV-E
 * guardianship or adoption assistance determination covering the month. The finance module combines
 * the answer with the agreement type's Title IV-E flag to pick the payment's funding source.
 */
export interface SubsidyIveEligibility {
  /** The ids of the agreements (of `agreements`) whose month (`YYYY-MM`) is IV-E eligible. */
  eligibleAgreements(tx: Tx, agreements: readonly SubsidyIveQuery[], month: string): Promise<Set<string>>;
}
export const SUBSIDY_IVE_ELIGIBILITY = Symbol('SUBSIDY_IVE_ELIGIBILITY');

/**
 * Increment 274 (Q8 (a); Q171-1): approving a guardianship agreement opens the child's Title IV-E
 * guardianship assistance determination (the IV-E supervisor assigns it as for a case worker's
 * send). Returns the determination's id, the existing one when it was opened before.
 */
export interface SubsidyIveOpener {
  openGuardianship(tx: Tx, input: { caseId: string; childPersonId: string }): Promise<string>;
  /**
   * Increment 282: the child's initial IV-E adoption assistance determination on the case, if one was
   * opened (the approved adoption agreement links it for the payment run's funding source, Q8 (b)).
   */
  adoptionDetermination?(tx: Tx, input: { caseId: string; childPersonId: string }): Promise<string | null>;
}
export const SUBSIDY_IVE_OPENER = Symbol('SUBSIDY_IVE_OPENER');
