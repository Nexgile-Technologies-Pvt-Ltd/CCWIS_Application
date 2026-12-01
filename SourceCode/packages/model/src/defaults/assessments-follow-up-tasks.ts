import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Increment 205 (A-19, follow-up triggers): a follow-up an assessment or a person record raises
 * (`workflow.AssessmentFollowUp.Raised.v1`) becomes a due item on the case: a workflow timer, so
 * it shows in the case's "What is due", in the owner's work queue and in the timer reminders. Three
 * tables, all agency-configurable:
 *
 * - `assessment.follow-up-template`: the assessment that fulfils each follow-up kind, the due
 *   item's label, and when it counts as done (`saved`: as soon as the follow-up assessment is
 *   saved, a draft included; `approved`: once approved, or completed when no approval is needed);
 * - `assessment.follow-up-due`: days until it is due when the fact carries no `dueOn`, and who owns
 *   it (open case assignment responsibilities, first match wins, `|`-separated);
 * - `assessment.health-follow-up`: the follow-up a health record of a type raises, by the program
 *   area of the person's open program assignment (behavioural health → the CANS reminder).
 */

const ANY = { any: true } as const;
const is = (value: string) => ({ eq: value });

const template = (followUp: string, form: string, label: string, doneOn: 'saved' | 'approved') => ({
  id: followUp,
  when: [is(followUp)],
  then: { template: form, label, doneOn },
});

export const ASSESSMENT_FOLLOW_UP_TEMPLATE: DecisionTable = {
  key: 'assessment.follow-up-template',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['followUp'],
  outputs: ['template', 'label', 'doneOn'],
  rules: [
    template('in-home-safety-assessment', 'safe-c', 'In-home safety assessment', 'approved'),
    template('out-of-home-safety-assessment', 'safe-c-ohp', 'Out-of-home safety assessment', 'approved'),
    template('placement-request', 'placement-request-attachment-a', 'Placement request', 'saved'),
    template('home-health-reassessment', 'home-health-report', 'Home health reassessment', 'approved'),
    template(
      'transportation-plan-school-of-origin',
      'transportation-plan-school-of-origin',
      'Transportation plan for the school of origin',
      'saved',
    ),
    template('cans-ohp-reminder', 'cans-ohp', 'CANS out-of-home (behavioural health entry)', 'approved'),
    template('cans-f-reminder', 'cans-f', 'CANS-F (behavioural health entry)', 'approved'),
  ],
};

const due = (followUp: string, days: number) => ({
  id: followUp,
  when: [is(followUp)],
  then: { days, owner: 'primary|family|child' },
});

/**
 * Product defaults; an agency sets its own days. A fact's `dueOn` (home health) wins over these.
 * v2 (demo validation, video 9, B-19): the transportation plan is in place "within five (5) school
 * days" of the best interest determination — one calendar week (7 days), not 10.
 */
export const ASSESSMENT_FOLLOW_UP_DUE: DecisionTable = {
  key: 'assessment.follow-up-due',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['followUp'],
  outputs: ['days', 'owner'],
  rules: [
    due('in-home-safety-assessment', 5),
    due('out-of-home-safety-assessment', 3),
    due('placement-request', 5),
    due('home-health-reassessment', 30),
    due('transportation-plan-school-of-origin', 7),
    due('cans-ohp-reminder', 30),
    due('cans-f-reminder', 30),
    { id: 'other', when: [ANY], then: { days: 14, owner: 'primary|family|child' } },
  ],
};

/** A behavioural health entry reminds the worker to complete the CANS (A-19, C-2.5). */
export const ASSESSMENT_HEALTH_FOLLOW_UP: DecisionTable = {
  key: 'assessment.health-follow-up',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['healthType', 'programArea'],
  outputs: ['followUp'],
  rules: [
    {
      id: 'behavioural-out-of-home',
      when: [is('behavioural-health'), is('out-of-home')],
      then: { followUp: 'cans-ohp-reminder' },
    },
    {
      id: 'behavioural-in-home',
      when: [is('behavioural-health'), is('in-home-services')],
      then: { followUp: 'cans-f-reminder' },
    },
    { id: 'none', when: [ANY, ANY], then: { followUp: 'none' } },
  ],
};

export const ASSESSMENT_FOLLOW_UP_TASK_RULES = [
  ASSESSMENT_FOLLOW_UP_TEMPLATE,
  ASSESSMENT_FOLLOW_UP_DUE,
  ASSESSMENT_HEALTH_FOLLOW_UP,
] as const;
