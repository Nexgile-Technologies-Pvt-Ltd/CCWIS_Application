import type { Condition, DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { APPROVAL_FIELDS, initiatedNow, prefilled } from './assessments-common.js';

/**
 * MFIRA, the Maryland family initial risk assessment (increment 91; split from assessments-cjams.ts):
 * the risk index form and its point, level and final-level decision tables.
 *
 * Increment 147 (CPS-IR video v1 @51m58s–55m24s): the CJAMS wording of the 16 index items, item 11
 * and item 12 split as the video shows (item 12: Alcohol and Drugs, each with a treatment status),
 * the per-item Neglect and Abuse scores and the total shown live, the scored risk level table, the
 * final risk level worked out live, the household member grid prefilled from the case, and the
 * weights the video shows. Weights the video does not show stay PLACEHOLDERS for an agency to replace.
 */

const ANY: Condition = { any: true };
const SELECT = 'Please Select values';
const yesNo = (key: string, label: string, requiredMessage = SELECT): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  required: true,
  requiredMessage,
});
const radio = (
  key: string,
  label: string,
  codeTable: string,
  extra: Partial<FieldDefinition> = {},
): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable,
  required: true,
  requiredMessage: SELECT,
  ...extra,
});
const multi = (key: string, label: string, codeTable: string, requiredMessage = SELECT): FieldDefinition => ({
  key,
  label: `${label} (Select all that apply)`,
  type: 'multiselect',
  codeTable,
  required: true,
  requiredMessage,
});
const status = (key: string, label: string, when: FieldDefinition['visibleWhen']): FieldDefinition =>
  radio(key, label, 'mfira-treatment-status', { visibleWhen: when });

/** MFIRA neglect/abuse index items, in the CJAMS wording (video v1 @52m30s–54m00s). */
const MFIRA_INDEX: readonly FieldDefinition[] = [
  radio('currentReport', '1. Current Report is for', 'mfira-current-report'),
  yesNo('priorCps', '2. Prior CPS Response (IR/AR)'),
  radio('priorNeglect', '2a. Prior Neglect', 'mfira-count', {
    visibleWhen: { field: 'priorCps', equals: 'yes' },
  }),
  radio('priorAbuse', '2b. Prior Abuse', 'mfira-count', {
    visibleWhen: { field: 'priorCps', equals: 'yes' },
  }),
  yesNo(
    'priorCase',
    '3. Household previously had an open in-home or out-of-home services case due to Child Abuse/Neglect (voluntary or court-ordered)',
  ),
  radio(
    'childrenInvolved',
    '4. Number of children identified as being directly involved in the current CPS response/ROH (including AR and ROH; does not include ROA)',
    'mfira-children-involved',
  ),
  yesNo('priorInjury', '5. Prior non-accidental injury to any child in the household'),
  radio('youngestAge', '6. Age of youngest child in the home', 'mfira-youngest'),
  multi(
    'childCharacteristics',
    '7. Characteristics of children in the household',
    'mfira-child-characteristics',
    'Please Select at least one',
  ),
  multi('caregiverAssessment', "8. Primary caregiver's assessment of incident", 'mfira-caregiver-assessment'),
  yesNo('physicalCare', "9. Primary caregiver provides physical care consistent with each child's needs"),
  multi(
    'caregiverCharacteristics',
    '10. Primary caregiver characteristics',
    'mfira-caregiver-characteristics',
  ),
  yesNo(
    'mentalHealth',
    '11. Primary caregiver has a past or current mental health problem (If yes, please select one)',
  ),
  status('mentalHealthStatus', 'Treatment status', { field: 'mentalHealth', equals: 'yes' }),
  yesNo('substance', '12. Primary caregiver has past or current alcohol or substance abuse problem'),
  {
    key: 'substanceKinds',
    label: 'Alcohol or drugs',
    type: 'multiselect',
    codeTable: 'mfira-substance',
    required: true,
    requiredMessage: 'Please Select at least one',
    visibleWhen: { field: 'substance', equals: 'yes' },
  },
  status('alcoholStatus', 'Alcohol (Select one)', { field: 'substanceKinds', includes: 'alcohol' }),
  status('drugsStatus', 'Drugs (Select one)', { field: 'substanceKinds', includes: 'drugs' }),
  radio(
    'secondarySubstance',
    '13. Secondary caregiver has past or current alcohol or substance abuse problem',
    'mfira-secondary',
  ),
  yesNo('historyAsChild', '14. Primary caregiver has a history of abuse or neglect as a child'),
  yesNo(
    'domesticViolence',
    '15. Two or more incidents of domestic violence in the household in the past year',
  ),
  multi('housing', '16. Housing', 'mfira-housing'),
];

/** The rows of the score columns: each item with the fields whose answers count for it. */
const SCORED_ITEMS = [
  ['currentReport'],
  ['priorCps'],
  ['priorNeglect'],
  ['priorAbuse'],
  ['priorCase'],
  ['childrenInvolved'],
  ['priorInjury'],
  ['youngestAge'],
  ['childCharacteristics'],
  ['caregiverAssessment'],
  ['physicalCare'],
  ['caregiverCharacteristics'],
  ['mentalHealth', 'mentalHealthStatus'],
  ['substance', 'alcoholStatus', 'drugsStatus'],
  ['secondarySubstance'],
  ['historyAsChild'],
  ['domesticViolence'],
  ['housing'],
].map((fields) => ({ key: fields[0]!, fields }));

const OVERRIDES_TEXT =
  'The worker may determine that policy or discretionary overrides are applicable to the family, which will result in a change in the overall risk level. If there is a policy override, select the appropriate override; the risk level will become very high. If there is a discretionary override, the risk level will increase one level, and a reason must be entered in the space provided. If there are no overrides, select "No overrides apply"; the risk level will remain the same.';

export const MFIRA: FormDefinition = {
  key: 'cps-ir.mfira',
  version: 2,
  facts: {
    policy: { anyOf: ['po1', 'po2', 'po3', 'po4'], equals: 'yes' },
    discretionary: { anyOf: ['discretionary'], equals: 'yes' },
  },
  scoring: {
    points: 'assessment.mfira-points',
    columns: [
      { key: 'neglect', label: 'Neglect Score' },
      { key: 'abuse', label: 'Abuse Score' },
    ],
    items: SCORED_ITEMS,
    level: 'assessment.mfira-level',
    fact: 'scored',
  },
  sections: [
    {
      key: 'household',
      label: 'Family and Household Composition',
      fields: [
        {
          key: 'unableToLocate',
          label: 'The Department is unable to locate the family/child',
          type: 'checkbox',
        },
        initiatedNow('initiatedOn', 'Date Time Assessment Initiated'),
        prefilled('headOfHousehold', 'Head Of Household Name', 'case.headOfHousehold'),
        prefilled('caseId', 'CPS/Service Case ID', 'case.number'),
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
            { key: 'caregiver', label: 'Primary Caregiver', type: 'select', codeTable: 'mfira-caregiver' },
          ],
        },
      ],
    },
    { key: 'index', label: 'Neglect/Abuse Index', fields: MFIRA_INDEX },
    {
      key: 'overrides',
      label: 'Scoring and Overrides',
      fields: [
        {
          key: 'scoredLevels',
          label: 'SCORED RISK LEVEL',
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
        { key: 'overridesText', label: 'OVERRIDES:', type: 'guidance', text: OVERRIDES_TEXT },
        {
          key: 'policyText',
          label: 'Policy Overrides:',
          type: 'guidance',
          text: 'Select "yes" if condition is applicable in the current review period. If any condition is applicable, override final risk level to very high.',
        },
        yesNo(
          'po1',
          '1. Sexual abuse case and the alleged maltreator is likely to have access to the child',
          'Please select values',
        ),
        yesNo('po2', '2. Non-accidental injury to a child younger than 3 years', 'Please select values'),
        yesNo('po3', '3. Severe non-accidental injury', 'Please select values'),
        yesNo(
          'po4',
          '4. Caregiver action or inaction resulted in death of a child due to abuse or neglect',
          'Please select values',
        ),
        {
          key: 'discretionaryText',
          label: 'Discretionary Override:',
          type: 'guidance',
          text: 'If a discretionary override is made, select "yes," select override risk level, and indicate reason. Risk level may be overridden one level higher.',
        },
        yesNo('discretionary', '5. If yes, override risk level', 'Please select values'),
        {
          key: 'discretionaryReason',
          label: 'Discretionary override reason',
          type: 'textarea',
          required: true,
          maxLength: 2000,
          visibleWhen: { field: 'discretionary', equals: 'yes' },
        },
        {
          key: 'finalRiskLevel',
          label: 'FINAL RISK LEVEL',
          type: 'decision',
          codeTable: 'risk-level',
          decision: { table: 'assessment.mfira-final', output: 'level', manual: [] },
        },
      ],
    },
    {
      key: 'supplemental',
      label: 'Supplemental Question',
      fields: [
        yesNo(
          'criminalHistory',
          'Does either caregiver have a history of criminal behaviour within the past three years?',
        ),
        radio('criminalPrimary', 'Primary caregiver', 'mfira-criminal', {
          visibleWhen: { field: 'criminalHistory', equals: 'yes' },
        }),
        radio('criminalSecondary', 'Secondary caregiver', 'mfira-criminal', {
          visibleWhen: { field: 'criminalHistory', equals: 'yes' },
        }),
      ],
    },
    { key: 'approval', label: 'Approval', fields: APPROVAL_FIELDS },
  ],
};

/**
 * MFIRA points by item and answer (neglect, abuse). Increment 147: the rows marked VIDEO are the
 * scores CJAMS shows for those answers (v1 @52m30s–54m00s: the demo answers total Neglect 7, Abuse
 * 3); every other row is a PLACEHOLDER weight for an agency to replace with its licensed weights.
 */
const P = (item: string, answer: string, neglect: number, abuse: number) => ({
  id: `${item}-${answer}`,
  when: [{ eq: item }, { eq: answer }],
  then: { neglect, abuse },
});
export const MFIRA_POINTS: DecisionTable = {
  key: 'assessment.mfira-points',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['item', 'answer'],
  outputs: ['neglect', 'abuse'],
  rules: [
    P('currentReport', 'neglect', 1, 0), // VIDEO
    P('currentReport', 'abuse', 0, 1),
    P('currentReport', 'both', 1, 1),
    P('priorCps', 'yes', 1, 0), // VIDEO
    P('priorNeglect', 'one', 1, 0),
    P('priorNeglect', 'two', 1, 0), // VIDEO
    P('priorNeglect', 'three-plus', 2, 0), // VIDEO
    P('priorAbuse', 'one', 0, 1),
    P('priorAbuse', 'two', 0, 1),
    P('priorAbuse', 'three-plus', 0, 2),
    P('priorCase', 'yes', 1, 1), // VIDEO
    P('childrenInvolved', 'four-plus', 1, 0),
    P('priorInjury', 'yes', 0, 1),
    P('youngestAge', 'under-2', 1, 0),
    P('childCharacteristics', 'medically-fragile', 1, 0),
    P('childCharacteristics', 'positive-toxicology', 1, 0),
    P('childCharacteristics', 'delinquency', 0, 1),
    P('childCharacteristics', 'mental-health', 0, 1),
    P('caregiverAssessment', 'blames-child', 0, 1),
    P('caregiverAssessment', 'justifies', 0, 1),
    P('physicalCare', 'no', 1, 0), // VIDEO
    P('caregiverCharacteristics', 'insufficient-support', 1, 0),
    P('caregiverCharacteristics', 'excessive-discipline', 0, 1),
    P('caregiverCharacteristics', 'domineering', 0, 1),
    P('mentalHealthStatus', 'in-treatment', 1, 0),
    P('mentalHealthStatus', 'not-engaged', 1, 1),
    P('mentalHealthStatus', 'unknown', 1, 0),
    P('alcoholStatus', 'in-treatment', 1, 0),
    P('alcoholStatus', 'not-engaged', 0, 1),
    P('alcoholStatus', 'unknown', 1, 0),
    P('drugsStatus', 'in-treatment', 1, 0),
    P('drugsStatus', 'not-engaged', 0, 1), // VIDEO
    P('drugsStatus', 'unknown', 1, 0),
    P('secondarySubstance', 'yes', 1, 0),
    P('historyAsChild', 'yes', 1, 1), // VIDEO
    P('domesticViolence', 'yes', 1, 1),
    P('housing', 'unsafe', 1, 0),
    P('housing', 'homeless', 1, 0),
    { id: 'none', when: [ANY, ANY], then: { neglect: 0, abuse: 0 } },
  ],
};

/** The scored risk level (CJAMS MFIRA score table). */
export const MFIRA_LEVEL: DecisionTable = {
  key: 'assessment.mfira-level',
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

/** CJAMS overrides: any policy override makes the risk very high; a discretionary one raises it a level. */
export const MFIRA_FINAL: DecisionTable = {
  key: 'assessment.mfira-final',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['scored', 'policy', 'discretionary'],
  outputs: ['level'],
  rules: [
    { id: 'policy', when: [ANY, { eq: true }, ANY], then: { level: 'very-high' } },
    { id: 'up-from-low', when: [{ eq: 'low' }, ANY, { eq: true }], then: { level: 'moderate' } },
    { id: 'up-from-moderate', when: [{ eq: 'moderate' }, ANY, { eq: true }], then: { level: 'high' } },
    { id: 'up-from-high', when: [{ eq: 'high' }, ANY, { eq: true }], then: { level: 'very-high' } },
    { id: 'very-high', when: [{ eq: 'very-high' }, ANY, ANY], then: { level: 'very-high' } },
    { id: 'high', when: [{ eq: 'high' }, ANY, ANY], then: { level: 'high' } },
    { id: 'moderate', when: [{ eq: 'moderate' }, ANY, ANY], then: { level: 'moderate' } },
    { id: 'low', when: [ANY, ANY, ANY], then: { level: 'low' } },
  ],
};
