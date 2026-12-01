import type { IconName, RecentItem, SectionMenuGroup } from '@ccwis/design/angular';
import type { AdoptionStepperView, AdoptionStop } from '../../../core/api/adoption-types';

/** Increment 280: the first stop, where Proceed and the case's Adoption tab open the page (ADP4-21). */
export const FIRST_STOP = 'tpr-recommendation';

/** Every stop has an icon (standing rule 2026-11-04); a stop an agency adds gets a generic one. */
const STOP_ICONS: Readonly<Record<string, IconName>> = {
  'tpr-recommendation': 'flag',
  'legal-custody': 'account_balance',
  'termination-of-parental-rights': 'link_off',
  'adoption-planning': 'list',
  'adoption-subsidy': 'attach_money',
  'break-the-link': 'lock',
};

/** The adoption planning page of an adoption, at a stop. */
export function stopRoute(caseId: string, adoptionId: string, stop: string = FIRST_STOP): string[] {
  return ['/app/casework/cases', caseId, 'adoption', adoptionId, stop];
}

/**
 * The stepper (ADP1-13, ADP2-32, ADP2-33): the stops in the video's order as a numbered section menu,
 * done stops ticked, a stop still waiting for another marked "Not started". Every stop opens (a done
 * stop re-opens read-only where its record is locked); a waiting stop says what to complete first.
 */
export function stopMenu(stops: readonly AdoptionStop[]): SectionMenuGroup[] {
  return [
    {
      items: stops.map((s) => ({
        id: s.key,
        label: s.label,
        icon: STOP_ICONS[s.key] ?? 'topic',
        marks: s.done ? { done: true } : { state: s.locked ? 'not-started' : 'in-progress' },
      })),
    },
  ];
}

/** A stop's status in words for the rail ("Complete", "Waiting for the TPR recommendation"). */
export function stopStatus(s: AdoptionStop): string {
  if (s.done) return 'Complete';
  if (s.locked) return `Waiting for: ${s.waitingFor.join(', ')}`;
  return 'Open';
}

/**
 * ADP1-34: after a TPR is recorded on the TPR stop, ask "Is the child in a pre-adoptive home?" when
 * the child's current placement is not one (no placement counts as not one).
 */
export function needsPlacementAlert(v: AdoptionStepperView): boolean {
  return !v.placement?.preAdoptive;
}

/** The adoption's events in the case history, newest first (the rail's recent activity). */
const ACTIVITY: readonly (readonly [prefix: string, label: string])[] = [
  ['casework.adoption-tpr-recommended', 'TPR recommended'],
  ['casework.adoption-unknown-parent-added', 'Unknown parent added'],
  ['casework.adoption-planning-saved', 'Adoption planning saved'],
  // Increment 281: the disclosure checklist's approval is the planning approval.
  ['casework.adoption-disclosure-saved', 'Adoption checklist saved'],
  ['casework.adoption-disclosure-submitted', 'Adoption planning submitted for approval'],
  ['casework.adoption-disclosure-approved', 'Adoption planning approved'],
  ['casework.adoption-disclosure-returned', 'Adoption planning denied'],
  ['casework.adoption-started', 'Adoption planning started'],
  ['casework.adoption-matching-saved', 'Search and matching saved'],
  ['casework.adoption-matched', 'Adoptive family selected'],
  ['casework.adoption-placed', 'Pre-adoptive placement confirmed'],
  ['casework.adoption-finalised', 'Adoption finalised'],
  ['casework.break-link-saved', 'Break the link saved'],
  ['casework.break-link-submitted', 'Break the link sent for approval'],
  ['casework.break-link-returned', 'Break the link returned'],
  ['court.parental-rights-recorded', 'Parental rights recorded'],
  // Increment 282: the adoption subsidy agreement (its audit entries name the adoption).
  ['finance.subsidy-agreement-drafted', 'Adoption subsidy agreement drafted'],
  ['finance.subsidy-agreement-submitted', 'Adoption subsidy agreement sent for approval'],
  ['finance.subsidy-agreement-approved', 'Adoption subsidy agreement approved'],
  ['finance.subsidy-agreement-denied', 'Adoption subsidy agreement rejected'],
];

export interface HistoryRow {
  readonly at: string;
  readonly action: string;
  readonly actorName?: string;
  readonly detail: Readonly<Record<string, unknown>> | null;
}

export function adoptionActivity(
  history: readonly HistoryRow[],
  adoptionId: string,
  when: (iso: string) => string,
  limit = 6,
): RecentItem[] {
  return history
    .map((h, i) => ({ h, i, label: ACTIVITY.find(([a]) => a === h.action)?.[1] }))
    .filter(
      (x) =>
        x.label &&
        // An adoption event names its adoption; a court event belongs to the case's children.
        (x.h.action.startsWith('court.') || x.h.detail?.['adoptionId'] === adoptionId),
    )
    .sort((a, b) => b.h.at.localeCompare(a.h.at) || b.i - a.i)
    .slice(0, limit)
    .map((x) => ({
      key: `${x.i}`,
      title: x.label!,
      detail: `${when(x.h.at)}${x.h.actorName ? ` · ${x.h.actorName}` : ''}`,
    }));
}
