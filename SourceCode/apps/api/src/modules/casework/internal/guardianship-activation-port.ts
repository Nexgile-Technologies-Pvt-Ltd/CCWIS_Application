import type { Tx } from '../../../infrastructure/unit-of-work.js';

/**
 * Increment 276: the subsidy-model events that may make a guardianship active
 * (`casework.guardianship-activation`, input `trigger`).
 */
export type GuardianshipActivationTrigger = 'first-rate-approved';

export interface GuardianshipActivationInput {
  readonly caseId: string;
  readonly childPersonId: string;
  readonly trigger: GuardianshipActivationTrigger;
  /** The guardianship start: the agreement start (the custody and guardianship order date). */
  readonly startOn: string;
}

/**
 * Increment 276 (GAP3-18…3-20): finance tells casework, inside the approving transaction, that a
 * guardianship subsidy event happened. When the decision table says the trigger activates, the
 * child's guardianship on the case becomes active from `startOn`, the guardianship assistance
 * program opens for the child from that date (updated by the approver) and the child's out-of-home
 * program ends on it. Returns whether the guardianship became active now (false when the table says
 * no, there is no guardianship, or it is already active).
 */
export interface GuardianshipActivation {
  activate(tx: Tx, input: GuardianshipActivationInput): Promise<boolean>;
}
export const GUARDIANSHIP_ACTIVATION = Symbol('GUARDIANSHIP_ACTIVATION');
