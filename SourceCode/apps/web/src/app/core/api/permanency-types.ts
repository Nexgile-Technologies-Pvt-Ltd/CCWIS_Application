/** Permanency plan types (moved out of casework-types.ts to keep it under the line limit). */
import type { Check } from './removal-types';

/** A permanency plan version for a child (increment 12). */
export interface PermanencyPlanView {
  /** Increment 178 (CJAMS Permanency Plan). */
  readonly concurrentSetOn?: string | null;
  readonly primaryComments?: string | null;
  readonly concurrentComments?: string | null;
  readonly achievedOn?: string | null;
  readonly questions?: import('@ccwis/engine-forms').FormResponse | null;
  readonly id: string;
  readonly childPersonId: string;
  readonly childName: string;
  readonly versionNo: number;
  /** Increment 132: the row version, sent as If-Match. */
  readonly version: number;
  readonly status: string;
  readonly primaryGoal: string;
  readonly concurrentGoal: string | null;
  readonly goalSetOn: string;
  readonly targetOn: string | null;
  readonly justification: string | null;
  readonly tprException: string | null;
  readonly tprExceptionReason: string | null;
  readonly decisionNote: string | null;
  readonly lastReviewedOn: string | null;
  readonly endedOn: string | null;
  readonly endReason: string | null;
  readonly checks: Check[];
  readonly reviews: PermanencyReviewView[];
  /** A later court order set a different goal (increment 26). */
  readonly courtGoal?: { goal: string; orderedOn: string } | null;
  /** Increment 235 (spec part B, B10). */
  readonly parent1PersonId?: string | null;
  readonly parent1Name?: string | null;
  readonly parent2PersonId?: string | null;
  readonly parent2Name?: string | null;
  /** Removal Date (read-only): the child's removal. */
  readonly removalDate?: string | null;
  /** TPR STATUS (code table permanency-tpr-status) and each parent's recorded end of rights. */
  readonly tpr?: {
    readonly status: string;
    readonly parent1: PermanencyParentRights | null;
    readonly parent2: PermanencyParentRights | null;
  };
  /** PLAN REVIEW DUE DATE and PLAN REVIEW STATUS (code table permanency-review-status). */
  readonly reviewDueOn?: string | null;
  readonly reviewStatus?: string;
  /** The pending approval the signed-in supervisor may decide on the page ("Permanency plan review"). */
  readonly approval?: { readonly id: string; readonly version: number } | null;
  /**
   * Increment 265 (decision Q4; GAP1-17, ADP1-12): "(144 days overdue)" after the review due date
   * (latest open removal + 180 days), the supervisor who decided the plan, and where the plan's
   * Proceed action goes (the current plan of a guardianship or adoption goal only).
   */
  readonly reviewOverdueDays?: number;
  readonly decidedByName?: string | null;
  readonly proceed?: PermanencyProceed | null;
  /** Increment 276 (GAP2-4, GAP3-7): the day the child's guardianship became active (current plan only). */
  readonly activeGuardianshipOn?: string | null;
}

/** Increment 265: the planning a current permanency plan proceeds into. */
export type PermanencyProceed = 'guardianship' | 'adoption';

/** Increment 235: a parent's recorded end of rights to the child (court). */
export interface PermanencyParentRights {
  readonly status: string;
  readonly effectiveOn: string | null;
  readonly appealed: boolean;
}

/** Increment 235 (B10 review history): a periodic review with its supervisor step. */
export interface PermanencyReviewView {
  readonly id: string;
  readonly reviewedOn: string;
  readonly remainsAppropriate: boolean;
  readonly progress: string;
  readonly barriers: string | null;
  readonly status?: string;
  readonly submittedByName?: string | null;
  readonly submittedOn?: string;
  readonly reviewedByName?: string | null;
  readonly decidedOn?: string | null;
  readonly decisionNote?: string | null;
  readonly approval?: { readonly id: string; readonly version: number } | null;
}
