import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { APPROVAL_FIELDS, initiatedNow, prefilled } from './assessments-common.js';
import {
  ANY,
  discretionaryReason,
  guidance,
  overridesText,
  points,
  POLICY_OVERRIDE_KEYS,
  POLICY_OVERRIDES,
  radio,
  selectAll,
  YES,
  yesNo,
} from './assessments-risk-common.js';

/**
 * Increment 211a: the family risk assessment (initial), rebuilt as the reference video shows it
 * (docs/briefs/instruments/211.md): a stepper of five steps ending in Approval — household, the
 * neglect/abuse index with the running scores, scoring and overrides with the computed final risk
 * level, the supplemental question, and approval.
 *
 * It replaces the increment 147 form (`cps-ir.mfira`, assessments-mfira.ts) for new instances of the
 * `mfira` template; that form keeps shipping, so instances given on it still view with it.
 *
 * The per-answer weights are NOT shown in the video (only the running scores). The points table below
 * holds PLACEHOLDER weights, each marked TO CONFIRM, for the product owner (open question in
 * docs/briefs/increment-211.md); an agency replaces them through configuration.
 */

/** Step 2: the 16 index items (video wording). */
const INDEX: readonly FieldDefinition[] = [
  radio('currentReport', '1. Current report is for', 'family-risk-current-report'),
  yesNo('priorCps', '2. Prior CPS response (investigation or alternative response)'),
  radio(
    'priorCase',
    '3. Household previously had an open in-home or out-of-home case due to child abuse/neglect (voluntary or court-ordered)',
    'family-risk-count',
  ),
  radio(
    'childrenInvolved',
    '4. Number of children identified as being directly involved in the current CPS response (including AR and risk-of-harm)',
    'family-risk-count',
  ),
  yesNo('priorInjury', '5. Prior non-accidental injury to any child in the household'),
  radio('youngestAge', '6. Age of youngest child in the home', 'family-risk-youngest'),
  selectAll(
    'childCharacteristics',
    '7. Characteristics of children in the household',
    'family-risk-child-characteristics',
  ),
  selectAll('caregiverAssessment', "8. Primary caregiver's assessment of incident", 'family-risk-incident'),
  yesNo('physicalCare', "9. Primary caregiver provides physical care consistent with each child's needs"),
  selectAll(
    'caregiverCharacteristics',
    '10. Primary caregiver characteristics',
    'family-risk-caregiver-characteristics',
  ),
  radio(
    'mentalHealth',
    '11. Primary caregiver has a past or current mental health problem (if yes, select one)',
    'family-risk-treatment',
  ),
  radio(
    'substance',
    '12. Primary caregiver has past or current alcohol or substance abuse problem',
    'family-risk-treatment',
  ),
  radio(
    'secondarySubstance',
    '13. Secondary caregiver has past or current alcohol or substance abuse problem',
    'family-risk-secondary-treatment',
  ),
  yesNo('historyAsChild', '14. Primary caregiver has a history of abuse or neglect as a child'),
  yesNo(
    'domesticViolence',
    '15. Two or more incidents of domestic violence in the household in the past year',
  ),
  selectAll('housing', '16. Housing', 'family-risk-housing'),
];

const UNABLE_TO_LOCATE: FieldDefinition = {
  key: 'unableToLocate',
  label: 'The agency is unable to locate the family/child',
  type: 'checkbox',
};

export const FAMILY_RISK: FormDefinition = {
  key: 'assessment.family-risk',
  version: 1,
  stepper: true,
  facts: {
    policy: { anyOf: [...POLICY_OVERRIDE_KEYS], equals: 'yes' },
    discretionary: { anyOf: ['discretionary'], equals: 'yes' },
  },
  scoring: {
    points: 'assessment.family-risk-points',
    columns: [
      { key: 'neglect', label: 'Neglect Score' },
      { key: 'abuse', label: 'Abuse Score' },
    ],
    items: INDEX.map((f) => ({ key: f.key, fields: [f.key] })),
    level: 'assessment.family-risk-level',
    fact: 'scored',
  },
  sections: [
    {
      key: 'household',
      label: 'Family and Household Composition',
      icon: 'people',
      fields: [
        UNABLE_TO_LOCATE,
        initiatedNow('initiatedOn', 'Date Time Assessment Initiated'),
        prefilled('headOfHousehold', 'Head of Household Name', 'case.headOfHousehold'),
        prefilled('caseId', 'Case ID', 'case.number'),
        {
          key: 'members',
          label: 'Household members',
          type: 'grid',
          addLabel: 'ADD NEW MEMBER',
          prefillRows: 'case.members',
          columns: [
            { key: 'name', label: 'Name', type: 'text', required: true, maxLength: 200 },
            { key: 'dob', label: 'DOB', type: 'date' },
            { key: 'relationship', label: 'Relationship', type: 'text', maxLength: 100 },
            { key: 'caregiver', label: 'Primary Caregiver', type: 'select', optionsFrom: 'case.persons' },
          ],
        },
      ],
    },
    { key: 'index', label: 'Neglect/Abuse Index', icon: 'assessment', fields: INDEX },
    {
      key: 'overrides',
      label: 'Scoring and Overrides',
      icon: 'trending_up',
      fields: [
        {
          key: 'scoredLevels',
          label: 'Scored risk level',
          type: 'guidance',
          table: {
            columns: ['Neglect Score', 'Abuse Score', 'Risk Level'],
            rows: [
              ['0–1', '0–1', 'Low'],
              ['2–4', '2–4', 'Moderate'],
              ['5–8', '5–8', 'High'],
              ['9+', '8+', 'Very High'],
            ],
          },
        },
        guidance('overridesText', 'Overrides', overridesText(false)),
        ...POLICY_OVERRIDES,
        guidance(
          'discretionaryText',
          'Discretionary override',
          'If a discretionary override is made, select yes, select override risk level, and indicate reason. Risk level may be overridden one level higher.',
        ),
        yesNo('discretionary', '5. If yes, override risk level'),
        discretionaryReason(),
        {
          key: 'finalRiskLevel',
          label: 'FINAL RISK LEVEL',
          type: 'decision',
          codeTable: 'risk-level',
          decision: { table: 'assessment.family-risk-final', output: 'level', manual: [] },
        },
      ],
    },
    {
      key: 'supplemental',
      label: 'Supplemental Question',
      icon: 'help_outline',
      fields: [
        guidance(
          'supplementalText',
          'S1. Criminal history within the past three years',
          'This question is not scored.',
        ),
        yesNo(
          'criminalHistory',
          'Does either caregiver have a history of criminal behavior within the past three years?',
        ),
      ],
    },
    { key: 'approval', label: 'Approval', icon: 'verified_user', approval: true, fields: APPROVAL_FIELDS },
  ],
};

/**
 * Neglect and abuse points per item answer. EVERY ROW IS A PLACEHOLDER WEIGHT, TO CONFIRM with the
 * product owner: the video shows only the running scores. Rows carried from the increment 147 form
 * are the weights it inferred from the scores shown there; the rest are new placeholders. An answer
 * with no row scores 0 (the last row).
 */
const P = (item: string, answer: string, neglect: number, abuse: number) =>
  points(item, answer, { neglect, abuse });
export const FAMILY_RISK_POINTS: DecisionTable = {
  key: 'assessment.family-risk-points',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['item', 'answer'],
  outputs: ['neglect', 'abuse'],
  rules: [
    P('currentReport', 'neglect', 1, 0), // TO CONFIRM
    P('currentReport', 'abuse', 0, 1), // TO CONFIRM
    P('currentReport', 'both', 1, 1), // TO CONFIRM
    P('priorCps', 'yes', 1, 1), // TO CONFIRM
    P('priorCase', 'four-plus', 1, 1), // TO CONFIRM
    P('childrenInvolved', 'four-plus', 1, 0), // TO CONFIRM
    P('priorInjury', 'yes', 0, 1), // TO CONFIRM
    P('youngestAge', 'under-2', 1, 0), // TO CONFIRM
    P('childCharacteristics', 'medically-fragile', 1, 0), // TO CONFIRM
    P('childCharacteristics', 'positive-toxicology', 1, 0), // TO CONFIRM
    P('childCharacteristics', 'delinquency', 0, 1), // TO CONFIRM
    P('childCharacteristics', 'mental-health', 0, 1), // TO CONFIRM
    P('caregiverAssessment', 'blames-child', 0, 1), // TO CONFIRM
    P('caregiverAssessment', 'justifies', 0, 1), // TO CONFIRM
    P('physicalCare', 'no', 1, 0), // TO CONFIRM
    P('caregiverCharacteristics', 'insufficient-support', 1, 0), // TO CONFIRM
    P('caregiverCharacteristics', 'excessive-discipline', 0, 1), // TO CONFIRM
    P('caregiverCharacteristics', 'domineering', 0, 1), // TO CONFIRM
    P('caregiverCharacteristics', 'delinquency', 0, 1), // TO CONFIRM
    P('mentalHealth', 'in-treatment', 1, 0), // TO CONFIRM
    P('mentalHealth', 'not-engaged', 1, 1), // TO CONFIRM
    P('mentalHealth', 'unknown', 1, 0), // TO CONFIRM
    P('substance', 'in-treatment', 1, 0), // TO CONFIRM
    P('substance', 'not-engaged', 1, 1), // TO CONFIRM
    P('substance', 'unknown', 1, 0), // TO CONFIRM
    P('secondarySubstance', 'in-treatment', 1, 0), // TO CONFIRM
    P('secondarySubstance', 'not-engaged', 1, 0), // TO CONFIRM
    P('secondarySubstance', 'unknown', 1, 0), // TO CONFIRM
    P('historyAsChild', 'yes', 1, 1), // TO CONFIRM
    P('domesticViolence', 'yes', 1, 1), // TO CONFIRM
    P('housing', 'unsafe', 1, 0), // TO CONFIRM
    P('housing', 'homeless', 1, 0), // TO CONFIRM
    { id: 'none', when: [ANY, ANY], then: { neglect: 0, abuse: 0 } },
  ],
};

/**
 * The scored risk level (video score table): the higher of the two scales. Neglect 0–1 low, 2–4
 * moderate, 5–8 high, 9+ very high; abuse 0–1 low, 2–4 moderate, 5–7 high, 8+ very high (the video's
 * "5–8 / 8+" overlap at 8 resolves to very high, as in increment 147).
 */
export const FAMILY_RISK_LEVEL: DecisionTable = {
  key: 'assessment.family-risk-level',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['neglect', 'abuse'],
  outputs: ['level'],
  rules: [
    { id: 'neglect-very-high', when: [{ gte: 9 }, ANY], then: { level: 'very-high' } },
    { id: 'abuse-very-high', when: [ANY, { gte: 8 }], then: { level: 'very-high' } },
    { id: 'neglect-high', when: [{ gte: 5 }, ANY], then: { level: 'high' } },
    { id: 'abuse-high', when: [ANY, { gte: 5 }], then: { level: 'high' } },
    { id: 'neglect-moderate', when: [{ gte: 2 }, ANY], then: { level: 'moderate' } },
    { id: 'abuse-moderate', when: [ANY, { gte: 2 }], then: { level: 'moderate' } },
    { id: 'low', when: [ANY, ANY], then: { level: 'low' } },
  ],
};

/** The final risk level: any policy override makes it very high; a discretionary one raises it a level. */
export const FAMILY_RISK_FINAL: DecisionTable = {
  key: 'assessment.family-risk-final',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['scored', 'policy', 'discretionary'],
  outputs: ['level'],
  rules: [
    { id: 'policy', when: [ANY, YES, ANY], then: { level: 'very-high' } },
    { id: 'up-from-low', when: [{ eq: 'low' }, ANY, YES], then: { level: 'moderate' } },
    { id: 'up-from-moderate', when: [{ eq: 'moderate' }, ANY, YES], then: { level: 'high' } },
    { id: 'up-from-high', when: [{ eq: 'high' }, ANY, YES], then: { level: 'very-high' } },
    { id: 'very-high', when: [{ eq: 'very-high' }, ANY, ANY], then: { level: 'very-high' } },
    { id: 'high', when: [{ eq: 'high' }, ANY, ANY], then: { level: 'high' } },
    { id: 'moderate', when: [{ eq: 'moderate' }, ANY, ANY], then: { level: 'moderate' } },
    { id: 'low', when: [ANY, ANY, ANY], then: { level: 'low' } },
  ],
};

export const FAMILY_RISK_RULES = [FAMILY_RISK_POINTS, FAMILY_RISK_LEVEL, FAMILY_RISK_FINAL] as const;
