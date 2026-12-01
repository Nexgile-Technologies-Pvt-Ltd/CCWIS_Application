import type { DecisionTable } from '@ccwis/engine-rules';
import { FAMILY_RISK, FAMILY_RISK_RULES } from './assessments-family-risk.js';
import {
  FAMILY_RISK_REASSESSMENT,
  FAMILY_RISK_REASSESSMENT_RULES,
} from './assessments-family-risk-reassessment.js';
import { SAFETY_IN_HOME } from './assessments-safety-in-home.js';
import { SAFETY_OUT_OF_HOME, SAFETY_OUT_OF_HOME_DECISION } from './assessments-safety-out-of-home.js';

/**
 * Increment 211: the safety and risk instruments' rules and option lists (the forms are in the form
 * registry, assessments-forms.index.ts). The in-home safety assessment keeps the increment 146
 * decision table (`assessment.safe-c-decision`).
 */
export { FAMILY_RISK, FAMILY_RISK_REASSESSMENT, SAFETY_IN_HOME, SAFETY_OUT_OF_HOME };

/**
 * Increment 211b: an answer a decision makes required, checked by the server when the assessment is
 * submitted (the renderer cannot compare a computed decision with an answer). Inputs: the form key,
 * then decision field values and answers by key; output `requires`, the answer that must be given
 * ('' for none). The reassessment needs the explanation when the planned action differs from the
 * recommended decision.
 */
const MISMATCH = 'Please explain why the planned action differs from the recommended decision';
export const DECISION_ANSWER_CHECKS: DecisionTable = {
  key: 'assessment.decision-answer-checks',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['form', 'recommendedDecision', 'plannedAction'],
  outputs: ['requires', 'message'],
  rules: [
    {
      id: 'reassessment-close-not-recommended',
      when: [{ eq: FAMILY_RISK_REASSESSMENT.key }, { eq: 'continue' }, { eq: 'close' }],
      then: { requires: 'mismatchReason', message: MISMATCH },
    },
    {
      id: 'reassessment-continue-not-recommended',
      when: [{ eq: FAMILY_RISK_REASSESSMENT.key }, { eq: 'close' }, { eq: 'continue' }],
      then: { requires: 'mismatchReason', message: MISMATCH },
    },
    { id: 'none', when: [{ any: true }, { any: true }, { any: true }], then: { requires: '', message: '' } },
  ],
};

export const SAFETY_RISK_RULES = [
  ...FAMILY_RISK_RULES,
  ...FAMILY_RISK_REASSESSMENT_RULES,
  SAFETY_OUT_OF_HOME_DECISION,
  DECISION_ANSWER_CHECKS,
] as const;

const list = (key: string, label: string, values: [string, string][]) => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});
const TREATMENT: [string, string][] = [
  ['no', 'No'],
  ['in-treatment', 'Currently in treatment'],
  ['not-engaged', 'Not engaged in treatment'],
  ['unknown', 'Unknown treatment status'],
];

/** The option lists, in the video wording (generic names; an agency relabels them). */
export const SAFETY_RISK_CODE_TABLES = [
  list('family-risk-current-report', 'Current report is for', [
    ['neglect', 'Neglect'],
    ['abuse', 'Abuse'],
    ['both', 'Both'],
    ['other', 'Other (risk of harm, risk of abuse, voluntary/self-referral)'],
  ]),
  list('family-risk-count', 'Zero to three, or four or more', [
    ['zero-to-three', 'Zero, one, two, or three'],
    ['four-plus', 'Four or more'],
  ]),
  list('family-risk-youngest', 'Age of youngest child', [
    ['two-plus', '2 or older'],
    ['under-2', 'Under 2'],
  ]),
  list('family-risk-child-characteristics', 'Characteristics of children', [
    ['medically-fragile', 'Medically fragile/failure to thrive'],
    ['positive-toxicology', 'Positive toxicology screen at birth'],
    ['physical-disability', 'Physical disability'],
    ['developmental-disability', 'Developmental disability'],
    ['learning-disability', 'Learning disability'],
    ['delinquency', 'Delinquency history'],
    ['mental-health', 'Mental health/behavior problems'],
    ['none', 'None of the above'],
  ]),
  list('family-risk-incident', "Caregiver's assessment of the incident", [
    ['blames-child', 'Blames child'],
    ['justifies', 'Justifies maltreatment of the child'],
    ['none', 'None of the above'],
  ]),
  list('family-risk-caregiver-characteristics', 'Primary caregiver characteristics', [
    ['insufficient-support', 'Provides insufficient emotional/psychological support'],
    ['excessive-discipline', 'Employs excessive/inappropriate discipline'],
    ['domineering', 'Domineering caregiver'],
    ['delinquency', 'Delinquency history'],
    ['none', 'None of the above'],
  ]),
  list('family-risk-treatment', 'Problem and treatment status', TREATMENT),
  list('family-risk-secondary-treatment', 'Secondary caregiver problem and treatment status', [
    ['none', 'No secondary caregiver'],
    ...TREATMENT,
  ]),
  list('family-risk-housing', 'Housing', [
    ['unsafe', 'Current housing physically unsafe'],
    ['homeless', 'Homeless at time CPS response began'],
    ['safe', 'Family has housing that is physically safe'],
  ]),
  list('reassessment-count', 'None, one, or two or more', [
    ['none', 'None'],
    ['one', 'One'],
    ['two-plus', 'Two or more'],
  ]),
  list('reassessment-child-characteristics', 'Characteristics of children', [
    ['medically-fragile', 'Medically fragile/failure to thrive'],
    ['developmental-disability', 'Developmental disability'],
    ['learning-disability', 'Learning disability'],
    ['physical-disability', 'Physical disability'],
    ['none', 'None of the above'],
  ]),
  list('reassessment-substance', 'Alcohol or substance abuse since the last assessment', [
    ['no-history', 'No history of alcohol or substance abuse problem'],
    ['no-current', 'No current problem; no intervention needed'],
    ['addressed', 'Yes, problem is being addressed'],
    ['not-addressed', 'Yes, problem is not being addressed'],
  ]),
  list('reassessment-adult-relationships', 'Adult relationships since the last assessment', [
    ['none', 'No problems with adult relationships'],
    ['problems', 'Yes, problems with adult relationships'],
  ]),
  list('reassessment-mental-health', 'Mental health since the last assessment', [
    ['no-history', 'No history of mental health problem'],
    ['no-current', 'No current problem; no intervention needed'],
    ['addressed', 'Yes, problem is being addressed'],
    ['not-addressed', 'Yes, problem is NOT being addressed'],
  ]),
  list('reassessment-plan-progress', 'Case plan progress', [
    [
      'demonstrated',
      'Demonstrates new skills consistent with case plan objectives OR is actively engaged in services and activities to gain new skills consistent with case plan objectives',
    ],
    [
      'not-demonstrated',
      'Does not demonstrate new skills consistent with case plan objectives AND/OR participation is minimal and insufficient to contribute to achieving case plan objectives',
    ],
  ]),
  list('reassessment-plan-progress-secondary', 'Case plan progress (secondary caregiver)', [
    [
      'demonstrated',
      'Demonstrates new skills consistent with case plan objectives OR is actively engaged in services and activities to gain new skills consistent with case plan objectives',
    ],
    [
      'not-demonstrated',
      'Does not demonstrate new skills consistent with case plan objectives AND/OR participation is minimal and insufficient to contribute to achieving case plan objectives',
    ],
    ['none', 'No secondary caregiver'],
  ]),
  list('reassessment-override-direction', 'Discretionary override direction', [
    ['higher', 'One level higher'],
    ['lower', 'One level lower'],
  ]),
  list('reassessment-action', 'Reassessment decision', [
    ['continue', 'Continue services'],
    ['close', 'Close'],
  ]),
  list('assessment-follow-up', 'Assessment follow-up', [
    ['none', 'No follow-up'],
    ['in-home-safety-assessment', 'In-home safety assessment required'],
    // Increment 207: suggested when the best interest determination is "remain in the school of origin".
    [
      'transportation-plan-school-of-origin',
      'Transportation plan for attending the school of origin suggested',
    ],
    // Increment 210: the home health report's reassessment (due N days after approval).
    ['home-health-reassessment', 'Home health reassessment due'],
    // Increment 205 (A-19): a behavioural health entry on the person record (assessment.health-follow-up).
    ['cans-ohp-reminder', 'CANS out-of-home reminder (behavioural health entry)'],
    ['cans-f-reminder', 'CANS-F reminder (behavioural health entry)'],
  ]),
  list('placement-context', 'Placement context', [
    ['current', 'Current Placement'],
    ['potential', 'Potential Resource'],
  ]),
  list('out-of-home-safety-decision', 'Out-of-home safety decision', [
    ['safe', 'Child is Safe (influences 1–12 marked YES)'],
    ['unsafe', 'Child is Unsafe (any influence 1–12 checked NO)'],
  ]),
  list('out-of-home-unsafe-context', 'Unsafe context', [
    ['whereabouts-unknown', 'a. Whereabouts of child/youth is unknown'],
    ['potential-resource', 'b. If placed with the potential resource provider'],
    ['current-placement', 'c. If they remain with the current placement/living arrangement'],
  ]),
] as const;
