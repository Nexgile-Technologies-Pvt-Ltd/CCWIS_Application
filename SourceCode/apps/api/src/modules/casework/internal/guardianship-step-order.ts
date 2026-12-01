/**
 * Increment 268 (GAP1-18, GAP2-7): the guardianship planning steps and their order, pure. The
 * order, labels, prerequisites and messages come from `casework.gap-step-order` (rules are data);
 * this file applies them to the status of each step.
 */

export type GapStepKey =
  'application' | 'agreement' | 'disclosure' | 'closing' | 'subsidy-rate' | 'annual-review' | 'suspension';

/**
 * The status of a step: a document sent to the supervisor (application, disclosure) goes
 * not-started → in-progress (saved) → review → approved or returned; the closing checklist is
 * saved; a step whose page is not in this release is not-available.
 */
export type GapStepStatus =
  'not-started' | 'in-progress' | 'review' | 'returned' | 'approved' | 'saved' | 'not-available';

/** One row of `casework.gap-step-order`. */
export interface GapStepRule {
  readonly key: GapStepKey;
  readonly order: number;
  readonly label: string;
  /** The step that must be done first ('' for none). */
  readonly after: string;
  /** What done means for `after`: approved, or saved (saved or approved). */
  readonly needs: string;
  /** What a step waiting for this one says. */
  readonly firstMessage: string;
}

export interface GapStepView {
  readonly key: GapStepKey;
  readonly order: number;
  readonly label: string;
  readonly status: GapStepStatus;
  /** False until the step's page is in the product (increments 274-278 for the subsidy steps). */
  readonly available: boolean;
  /** The step waits for an earlier one, and the message that says which. */
  readonly locked: boolean;
  readonly lockedReason: string | null;
}

/** The status of a document step from its approval status and whether answers were saved. */
export function documentStepStatus(approval: string, saved: boolean): GapStepStatus {
  if (approval === 'approved') return 'approved';
  if (approval === 'submitted') return 'review';
  if (approval === 'returned') return 'returned';
  return saved ? 'in-progress' : 'not-started';
}

/** Whether a step's status is what the next step needs. */
export function satisfies(status: GapStepStatus, needs: string): boolean {
  if (needs === 'approved') return status === 'approved';
  if (needs === 'saved') return status === 'saved' || status === 'approved';
  return true;
}

/**
 * The steps in order with their lock. A step waits for its `after` step; a step that is not
 * available passes the wait on to the step before it (so the disclosure checklist waits for the
 * approved application while the agreement step is not in the product).
 */
export function gapSteps(
  rules: readonly GapStepRule[],
  status: (key: GapStepKey) => GapStepStatus,
): GapStepView[] {
  const byKey = new Map(rules.map((r) => [r.key as string, r]));
  return [...rules]
    .sort((a, b) => a.order - b.order)
    .map((rule) => {
      const own = status(rule.key);
      let reason: string | null = null;
      let current: GapStepRule = rule;
      const seen = new Set<string>([rule.key]);
      while (current.after && byKey.has(current.after) && !seen.has(current.after)) {
        const before = byKey.get(current.after)!;
        seen.add(before.key);
        const st = status(before.key);
        // The missing step's own rule says what its predecessor must be (closing: saved).
        if (st === 'not-available') {
          current = before;
          continue;
        }
        if (!satisfies(st, current.needs)) reason = before.firstMessage;
        break;
      }
      return {
        key: rule.key,
        order: rule.order,
        label: rule.label,
        status: own,
        available: own !== 'not-available',
        locked: reason !== null,
        lockedReason: reason,
      };
    });
}
