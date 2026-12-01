import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Increment 268 (GAP1-18, GAP2-7): the guardianship planning steps, in the order the planning page
 * shows them: Application, Agreement, Disclosure checklist, Closing checklist, Subsidy rate, Annual
 * review, Suspension. The keys are the page's step keys (`GapStepKey` in the casework API).
 */
export const GAP_STEP_KEYS = [
  'application',
  'agreement',
  'disclosure',
  'closing',
  'subsidy-rate',
  'annual-review',
  'suspension',
] as const;

const step = (
  key: (typeof GAP_STEP_KEYS)[number],
  order: number,
  label: string,
  after: string,
  needs: '' | 'approved' | 'saved',
  firstMessage: string,
) => ({ id: key, when: [{ eq: key }], then: { order, label, after, needs, firstMessage } });

/**
 * Increment 268 (GAP2-7; "Please complete Disclosure checklist" in the video): the step order rule.
 * Each row is one step:
 *
 * - `order`, `label`: its place and name on the stepper;
 * - `after`: the step that must be done first ('' for none), and `needs`: what "done" means for it,
 *   `approved` (the supervisor approved it) or `saved` (saved, or approved);
 * - `firstMessage`: what a step that waits for THIS one says ("Complete the disclosure checklist
 *   first.").
 *
 * A step whose page is not in this release (the agreement, subsidy rate, annual review and
 * suspension until increments 274-278) does not hold the order up: the step after it waits for the
 * step before it instead. An agency that does not need the supervisor's approval of a document
 * (`casework.guardianship-requirements`) sets that step's `needs` to `saved` here too.
 */
export const GAP_STEP_ORDER: DecisionTable = {
  key: 'casework.gap-step-order',
  // v2 (increment 270, Q6): saving the closing checklist grants the guardianship; the Subsidy rate
  // step (and after it the annual review and suspension) waits for that save.
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['step'],
  outputs: ['order', 'label', 'after', 'needs', 'firstMessage'],
  rules: [
    step('application', 1, 'Application', '', '', 'Complete the application first.'),
    step('agreement', 2, 'Agreement', 'application', 'approved', 'Complete the agreement first.'),
    step(
      'disclosure',
      3,
      'Disclosure checklist',
      'agreement',
      'approved',
      'Complete the disclosure checklist first.',
    ),
    step('closing', 4, 'Closing checklist', 'disclosure', 'approved', 'Save the closing checklist first.'),
    step('subsidy-rate', 5, 'Subsidy rate', 'closing', 'saved', 'Complete the subsidy rate first.'),
    step(
      'annual-review',
      6,
      'Annual review',
      'subsidy-rate',
      'approved',
      'Complete the annual review first.',
    ),
    step('suspension', 7, 'Suspension', 'subsidy-rate', 'approved', 'Complete the suspension first.'),
  ],
};

export const GUARDIANSHIP_268_RULES = [GAP_STEP_ORDER] as const;
