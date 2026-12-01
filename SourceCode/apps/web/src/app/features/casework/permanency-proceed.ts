import type { PermanencyPlanView, PermanencyProceed, ServiceCaseView } from '../../core/api/casework-types';

/**
 * Increment 265 (GAP1-17, GAP1-31, GAP1-45, ADP1-12): where a plan row's Proceed action goes. The
 * ONE place to change it: today the service case's Guardianship or Adoption tab; increments 268
 * (guardianship planning stepper) and 280 (adoption planning stepper) re-point it to their pages
 * by returning `{ kind: 'route', ... }`, which the service case page navigates to.
 */
export type ProceedDestination =
  | { readonly kind: 'tab'; readonly tab: PermanencyProceed }
  | {
      readonly kind: 'route';
      readonly commands: readonly string[];
      readonly queryParams?: Record<string, string>;
    };

export function proceedDestination(
  caseId: string,
  target: PermanencyProceed,
  childPersonId: string,
): ProceedDestination {
  // Increment 268 (GAP1-18): guardianship opens the planning page on the child's Application step.
  if (target === 'guardianship')
    return {
      kind: 'route',
      commands: ['/app/casework/cases', caseId, 'guardianship'],
      queryParams: { child: childPersonId },
    };
  // Increment 280 (ADP1-12): adoption opens the adoption planning page, which finds (or starts) the
  // child's adoption and lands on the TPR recommendation.
  if (target === 'adoption')
    return {
      kind: 'route',
      commands: ['/app/casework/cases', caseId, 'adoption'],
      queryParams: { child: childPersonId },
    };
  return { kind: 'tab', tab: target };
}

/** The Proceed button's words ("Proceed to guardianship planning"). */
export const PROCEED_LABEL: Record<PermanencyProceed, string> = {
  guardianship: 'Proceed to guardianship planning',
  adoption: 'Proceed to adoption planning',
};

/** A Proceed request from the permanency section: the plan's target and child. */
export interface ProceedRequest {
  readonly target: PermanencyProceed;
  readonly childPersonId: string;
}

/**
 * Increment 265 (GAP1-31, GAP4-5, ADP1-3): the children of the case who have no approved placement
 * in an open removal; the API refuses their plan ("Add a placement before a permanency plan.").
 */
export function unplacedChildren(c: ServiceCaseView): ServiceCaseView['members'] {
  const open = new Set(['submitted', 'in-care', 'exit-requested']);
  return c.members.filter(
    (m) =>
      m.roles.includes('child') &&
      !c.removals.some(
        (r) =>
          r.childPersonId === m.personId &&
          open.has(r.status) &&
          r.placements.some((p) => p.status === 'approved'),
      ),
  );
}

/** The latest version of each child's plan, newest first (the rail's "current plan" per child). */
export function latestPlans(plans: readonly PermanencyPlanView[]): PermanencyPlanView[] {
  const seen = new Set<string>();
  return [...plans]
    .sort((a, b) => b.versionNo - a.versionNo)
    .filter((p) => (seen.has(p.childPersonId) ? false : (seen.add(p.childPersonId), true)));
}
