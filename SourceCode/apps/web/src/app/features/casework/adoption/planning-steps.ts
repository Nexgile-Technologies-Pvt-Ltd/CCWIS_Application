import type { IconName, SectionMenuGroup } from '@ccwis/design/angular';
import type { AdoptionPlanningView, PlanningSubStep } from '../../../core/api/adoption-types';

/** Increment 281: the first sub-step of the adoption planning stop (ADP1-36). */
export const FIRST_SUB_STEP = 'efforts';
/** The product's extra adoption steps (decision Q12), after the video's five sub-steps. */
export const AGENCY_STEPS = 'agency-steps';

/** Every sub-step has an icon (standing rule 2026-11-04); one an agency adds gets a generic one. */
const ICONS: Readonly<Record<string, IconName>> = {
  efforts: 'trending_up',
  ties: 'favorite',
  narrative: 'format_quote',
  aca: 'verified',
  disclosure: 'check_circle_outline',
  [AGENCY_STEPS]: 'settings',
};

/** The adoption planning stop of an adoption, at a sub-step. */
export function subStepRoute(caseId: string, adoptionId: string, sub: string): string[] {
  return ['/app/casework/cases', caseId, 'adoption', adoptionId, 'adoption-planning', sub];
}

/**
 * The sub-step bar (ADP1-36, ADP2-4): the video's five sub-steps in order, a complete one ticked, a
 * required one not yet complete marked so; then the agency's own adoption steps (Q12).
 */
export function subStepMenu(steps: readonly PlanningSubStep[]): SectionMenuGroup[] {
  return [
    {
      items: [
        ...steps.map((s) => ({
          id: s.key,
          label: s.label,
          icon: ICONS[s.key] ?? 'topic',
          marks: s.complete ? { done: true } : { required: s.required, state: 'in-progress' as const },
        })),
        { id: AGENCY_STEPS, label: 'Agency adoption steps', icon: ICONS[AGENCY_STEPS]! },
      ],
    },
  ];
}

/** A sub-step's status in words for the rail. */
export function subStepStatus(s: PlanningSubStep): string {
  if (s.complete) return 'Complete';
  return s.required ? 'Not complete' : 'Not complete (optional)';
}

/** The sub-step after this one, for "Save and continue" (the last one stays). */
export function nextSubStep(steps: readonly PlanningSubStep[], key: string): string {
  const i = steps.findIndex((s) => s.key === key);
  return steps[i + 1]?.key ?? key;
}

/** The planning approval status in the video's words (Approval status: Review, Approved). */
export function approvalStatus(p: Pick<AdoptionPlanningView, 'approval'>): string {
  return (
    {
      none: 'Not submitted',
      submitted: 'Review',
      returned: 'Denied: returned for changes',
      approved: 'Approved',
    }[p.approval.status] ?? p.approval.status
  );
}

/** "Planning validation" (ADP3-5): the sub-steps a refused submit names (code PLANNING_INCOMPLETE). */
export function incompleteFrom(
  details: readonly { field?: string; code?: string; message: string }[] | undefined,
): { key: string; label: string }[] {
  return (details ?? [])
    .filter((d) => d.code === 'PLANNING_INCOMPLETE' && d.field)
    .map((d) => ({ key: d.field!, label: d.message }));
}
