import type { InputSignal, Type } from '@angular/core';
import type { KitTone } from '@ccwis/design/angular';
import type { IconName } from '@ccwis/design/menu';
import type { ServiceCaseView } from '../../core/api/casework-types';
import type { GapStep, GapStepKey, GapStepStatus, GuardianshipView } from '../../core/api/guardianship-types';

/**
 * Increment 268: what the planning page gives the component of the step it shows. A step
 * component has ONE input, `context`; it saves through the API and calls `reload` with the
 * confirmation, and the page reloads the record, the steps and the rail.
 */
export interface GapStepContext {
  readonly caseView: ServiceCaseView;
  readonly guardianship: GuardianshipView;
  readonly step: GapStep;
  /** The family worker may change this step: open case, planning, and the step is not locked. */
  readonly editable: boolean;
  readonly reload: (message: string) => Promise<void>;
}

/** The shape of a step component (`context = input.required<GapStepContext>()`). */
export interface GapStepComponent {
  readonly context: InputSignal<GapStepContext>;
}

/** Each step's icon (every menu item has one) and its route segment (the step key). */
export const GAP_STEP_ICONS: Readonly<Record<GapStepKey, IconName>> = {
  application: 'contact_page',
  agreement: 'verified',
  disclosure: 'list',
  closing: 'check_circle',
  'subsidy-rate': 'attach_money',
  'annual-review': 'event',
  suspension: 'do_not_disturb',
};

const KEYS: readonly GapStepKey[] = Object.keys(GAP_STEP_ICONS) as GapStepKey[];

/** A route's step segment, when it names a step. */
export const isGapStep = (s: string | undefined): s is GapStepKey => KEYS.includes(s as GapStepKey);

/** The status in words, and its tone (never colour alone: the word is always shown). */
const STATUS: Readonly<Record<GapStepStatus, readonly [string, KitTone]>> = {
  'not-started': ['Not started', 'neutral'],
  'in-progress': ['Saved, not sent', 'info'],
  review: ['Waiting for the supervisor', 'info'],
  returned: ['Returned for changes', 'warning'],
  approved: ['Approved', 'success'],
  saved: ['Saved', 'success'],
  'not-available': ['Not yet available', 'neutral'],
};

/** What the stepper and the rail say about a step: locked comes first while nothing is done. */
export function stepStatusText(s: GapStep): { readonly text: string; readonly tone: KitTone } {
  if (s.available && s.locked && (s.status === 'not-started' || s.status === 'in-progress'))
    return { text: 'Locked', tone: 'neutral' };
  const [text, tone] = STATUS[s.status];
  return { text, tone };
}

/** Whether a step is done (approved or saved). */
export const stepDone = (s: GapStep): boolean => s.status === 'approved' || s.status === 'saved';

/** The planning page's route for a step. */
export function gapStepRoute(caseId: string, guardianshipId: string, step: GapStepKey): string[] {
  return ['/app/casework/cases', caseId, 'guardianship', guardianshipId, step];
}

/**
 * The component of each step. Increments 274-278 add the agreement, subsidy rate, annual review
 * and suspension here (and the API gives their status); the stepper and the page do not change.
 * A step without a component shows "not yet available".
 */
export type GapStepRegistry = Partial<Record<GapStepKey, Type<GapStepComponent>>>;
