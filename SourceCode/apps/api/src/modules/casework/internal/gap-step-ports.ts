import type { Tx } from '../../../infrastructure/unit-of-work.js';

/** Increment 275: the status of a guardianship planning step, as `casework.gap-step-order` reads it. */
export type GapStepSourceStatus =
  'not-started' | 'in-progress' | 'review' | 'returned' | 'approved' | 'saved';
/**
 * Increment 275: a guardianship planning step whose record another module owns (finance: the
 * subsidy rate periods). The planning page reads the step's status from it; without a source the
 * step stays "not yet available".
 */
export interface GapStepSource {
  readonly steps: readonly string[];
  gapStepStatus(
    tx: Tx,
    guardianship: { readonly caseId: string; readonly childPersonId: string },
    step: string,
  ): Promise<GapStepSourceStatus>;
}
/**
 * Increment 275: the server side of `casework.gap-step-order` for a step another module owns. Refuses
 * (InvalidTransitionError) when the child has no guardianship on the case or the step waits for an
 * earlier one ("Save the closing checklist first.").
 */
export interface GapStepGuard {
  assertStepOpen(tx: Tx, caseId: string, childPersonId: string, step: string): Promise<void>;
}
export const GAP_STEP_GUARD = Symbol('GAP_STEP_GUARD');

/** Increment 274: a guardianship in planning as the steps of other modules see it. */
export interface GapGuardianshipFact {
  readonly id: string;
  readonly caseId: string;
  readonly childPersonId: string;
  /** planning | finalised | withdrawn */
  readonly status: string;
  readonly guardianProviderId: string | null;
}
/**
 * Increment 274 (GAP2-7): the guardianship planning step order for the steps other modules own (the
 * agreement in finance). `openStep` returns the guardianship and refuses a step that waits for an
 * earlier one ("Complete the application first.") or a guardianship no longer in planning.
 */
export interface GapStepGate {
  guardianship(tx: Tx, guardianshipId: string): Promise<GapGuardianshipFact>;
  openStep(tx: Tx, guardianshipId: string, step: string): Promise<GapGuardianshipFact>;
}
export const GAP_STEP_GATE = Symbol('GAP_STEP_GATE');
