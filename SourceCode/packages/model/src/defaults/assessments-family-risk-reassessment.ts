import type { Condition, DecisionTable } from '@ccwis/engine-rules';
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
 * Increment 211b: the family risk reassessment, one page as the reference video shows it
 * (docs/briefs/instruments/211.md): household, the risk index RR1–RR10 with a score per item and the
 * total, the score table, the overrides (the discretionary one moves the level one up OR one down),
 * the recommended decision, the planned action and the explanation when they differ, and sign-off.
 * It replaces the placeholder form of the `md-family-risk-reassessment` template.
 *
 * Rules are data: the item scores (as the video gives them), the level, the final level with its
 * recommended decision, the mismatch check (`assessment.decision-answer-checks`) and the follow-up
 * a planned Close raises (an in-home safety assessment; published as an outbox fact on approval).
 */

const HOUSEHOLD: FieldDefinition = {
  key: 'household',
  label: 'Household',
  type: 'grid',
  addLabel: 'Add Household',
  columns: [
    { key: 'person', label: 'Name', type: 'select', optionsFrom: 'case.persons', required: true },
    { key: 'dob', label: 'DOB', type: 'date', fillFrom: { column: 'person', attribute: 'dob' } },
    {
      key: 'age',
      label: 'Age',
      type: 'text',
      maxLength: 20,
      fillFrom: { column: 'person', attribute: 'age' },
    },
    {
      key: 'relationship',
      label: 'Relationship',
      type: 'text',
      maxLength: 100,
      fillFrom: { column: 'person', attribute: 'relationship', editable: true },
    },
  ],
};

/** RR1–RR10 (video wording); RR10 has a primary and a secondary caregiver column. */
const RISK_INDEX: readonly FieldDefinition[] = [
  radio(
    'rr1',
    'RR1. Household previously received CPS response (voluntary/court-ordered)',
    'reassessment-count',
  ),
  radio('rr2', 'RR2. Prior CPS response (investigation/alternative response)', 'reassessment-count'),
  yesNo('rr3', 'RR3. Primary caregiver has a history of abuse or neglect as a child'),
  selectAll('rr4', 'RR4. Characteristics of children in the household', 'reassessment-child-characteristics'),
  guidance(
    'sinceText',
    'Case observations',
    'The following case observations pertain to the period since the last risk assessment or reassessment.',
  ),
  yesNo('rr5', 'RR5. New CPS response of abuse or neglect since the last assessment/reassessment'),
  radio(
    'rr6',
    'RR6. Primary caregiver alcohol or substance abuse since the last assessment',
    'reassessment-substance',
  ),
  radio('rr7', 'RR7. Adult relationships since the last assessment', 'reassessment-adult-relationships'),
  radio(
    'rr8',
    'RR8. Primary caregiver mental health since the last assessment (select one)',
    'reassessment-mental-health',
  ),
  yesNo('rr9', "RR9. Primary caregiver provides physical care consistent with each child's needs"),
  radio('rr10Primary', 'RR10. Case plan progress: Primary Caregiver', 'reassessment-plan-progress'),
  radio(
    'rr10Secondary',
    'RR10. Case plan progress: Secondary Caregiver',
    'reassessment-plan-progress-secondary',
  ),
];

const ITEMS = RISK_INDEX.filter((f) => f.type !== 'guidance');

export const FAMILY_RISK_REASSESSMENT: FormDefinition = {
  key: 'assessment.family-risk-reassessment',
  version: 1,
  facts: {
    policy: { anyOf: [...POLICY_OVERRIDE_KEYS], equals: 'yes' },
    discretionary: { anyOf: ['discretionary'], equals: 'yes' },
    lower: { anyOf: ['discretionaryDirection'], equals: 'lower' },
    plannedClose: { anyOf: ['plannedAction'], equals: 'close' },
  },
  scoring: {
    points: 'assessment.family-risk-reassessment-points',
    columns: [{ key: 'score', label: 'Score' }],
    items: ITEMS.map((f) => ({ key: f.key, fields: [f.key] })),
    level: 'assessment.family-risk-reassessment-level',
    fact: 'scored',
  },
  sections: [
    {
      key: 'header',
      label: 'Family Risk Reassessment',
      fields: [
        initiatedNow('initiatedOn', 'Date Time Assessment Initiated'),
        prefilled('headOfHousehold', 'Head of Household Name', 'case.headOfHousehold'),
        prefilled('caseId', 'Case ID', 'case.number'),
      ],
    },
    { key: 'household', label: 'SECTION 1: Household', fields: [HOUSEHOLD] },
    { key: 'index', label: 'SECTION 2: Risk Index', fields: RISK_INDEX },
    {
      key: 'overrides',
      label: 'SECTION 3: Score Table and Overrides',
      fields: [
        {
          key: 'scoreTable',
          label: 'Scored risk level',
          type: 'guidance',
          table: {
            columns: ['Score', 'Risk Level'],
            rows: [
              ['0–1', 'Low'],
              ['2–4', 'Moderate'],
              ['5–7', 'High'],
              ['8+', 'Very High'],
            ],
          },
        },
        guidance('overridesText', 'Overrides', overridesText(true)),
        ...POLICY_OVERRIDES,
        guidance(
          'discretionaryText',
          'Discretionary override',
          'If a discretionary override is made, select yes, select the direction, and indicate reason. Risk level may be overridden one level higher or lower.',
        ),
        yesNo('discretionary', '5. Discretionary override'),
        radio('discretionaryDirection', 'If yes, override risk level', 'reassessment-override-direction', {
          required: false,
          visibleWhen: { field: 'discretionary', equals: 'yes' },
          requiredWhen: { field: 'discretionary', equals: 'yes' },
        }),
        discretionaryReason(),
        {
          key: 'finalRiskLevel',
          label: 'FINAL RISK LEVEL',
          type: 'decision',
          codeTable: 'risk-level',
          decision: { table: 'assessment.family-risk-reassessment-final', output: 'level', manual: [] },
        },
        {
          key: 'recommendedTable',
          label: 'Recommended decision',
          type: 'guidance',
          text: '*Unless unresolved safety threats remain.',
          table: {
            columns: ['Risk Level', 'Recommended Decision'],
            rows: [
              ['Low', 'Close*'],
              ['Moderate', 'Close*'],
              ['High', 'Continue services'],
              ['Very High', 'Continue services'],
            ],
          },
        },
        {
          key: 'recommendedDecision',
          label: 'RECOMMENDED DECISION',
          type: 'decision',
          codeTable: 'reassessment-action',
          decision: { table: 'assessment.family-risk-reassessment-final', output: 'recommended', manual: [] },
        },
        radio('plannedAction', 'PLANNED ACTION', 'reassessment-action'),
        {
          key: 'closingNote',
          label: 'Closing safety assessment',
          type: 'guidance',
          text: 'A closing safety assessment is required.',
          visibleWhen: { field: 'plannedAction', equals: 'close' },
        },
        {
          key: 'followUp',
          label: 'Follow-up',
          type: 'decision',
          codeTable: 'assessment-follow-up',
          decision: {
            table: 'assessment.family-risk-reassessment-follow-up',
            output: 'followUp',
            manual: [],
          },
        },
        {
          key: 'mismatchReason',
          label: 'If recommended decision and planned action do not match, explain why:',
          type: 'textarea',
          maxLength: 4000,
        },
      ],
    },
    { key: 'approval', label: 'Approval', fields: APPROVAL_FIELDS },
  ],
};

/** RR item scores, as the video gives them; an answer with no row scores 0. */
const S = (item: string, answer: string, score: number) => points(item, answer, { score });
export const FAMILY_RISK_REASSESSMENT_POINTS: DecisionTable = {
  key: 'assessment.family-risk-reassessment-points',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['item', 'answer'],
  outputs: ['score'],
  rules: [
    S('rr1', 'one', 1),
    S('rr1', 'two-plus', 2),
    S('rr2', 'one', 1),
    S('rr2', 'two-plus', 2),
    S('rr3', 'yes', 1),
    S('rr4', 'medically-fragile', 1),
    S('rr4', 'developmental-disability', 1),
    S('rr4', 'learning-disability', 1),
    S('rr4', 'physical-disability', 1),
    S('rr5', 'yes', 1),
    S('rr6', 'not-addressed', 1),
    S('rr7', 'problems', 1),
    S('rr8', 'not-addressed', 1),
    S('rr9', 'no', 1),
    S('rr10Primary', 'not-demonstrated', 1),
    S('rr10Secondary', 'not-demonstrated', 1),
    { id: 'none', when: [ANY, ANY], then: { score: 0 } },
  ],
};

/** The score table: 0–1 low, 2–4 moderate, 5–7 high, 8+ very high. */
export const FAMILY_RISK_REASSESSMENT_LEVEL: DecisionTable = {
  key: 'assessment.family-risk-reassessment-level',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['score'],
  outputs: ['level'],
  rules: [
    { id: 'very-high', when: [{ gte: 8 }], then: { level: 'very-high' } },
    { id: 'high', when: [{ gte: 5 }], then: { level: 'high' } },
    { id: 'moderate', when: [{ gte: 2 }], then: { level: 'moderate' } },
    { id: 'low', when: [ANY], then: { level: 'low' } },
  ],
};

const close = 'close';
const cont = 'continue';
const L = (id: string, when: readonly Condition[], level: string, recommended: string) => ({
  id,
  when,
  then: { level, recommended },
});

/**
 * The final risk level and its recommended decision (low or moderate: close, unless unresolved
 * safety threats remain; high or very high: continue services). A policy override makes it very
 * high; a discretionary override moves it one level up, or one level down when the worker says
 * lower; the ends stay where they are.
 */
export const FAMILY_RISK_REASSESSMENT_FINAL: DecisionTable = {
  key: 'assessment.family-risk-reassessment-final',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['scored', 'policy', 'discretionary', 'lower'],
  outputs: ['level', 'recommended'],
  rules: [
    L('policy', [ANY, YES, ANY, ANY], 'very-high', cont),
    L('down-from-low', [{ eq: 'low' }, ANY, YES, YES], 'low', close),
    L('down-from-moderate', [{ eq: 'moderate' }, ANY, YES, YES], 'low', close),
    L('down-from-high', [{ eq: 'high' }, ANY, YES, YES], 'moderate', close),
    L('down-from-very-high', [{ eq: 'very-high' }, ANY, YES, YES], 'high', cont),
    L('up-from-low', [{ eq: 'low' }, ANY, YES, ANY], 'moderate', close),
    L('up-from-moderate', [{ eq: 'moderate' }, ANY, YES, ANY], 'high', cont),
    L('up-from-high', [{ eq: 'high' }, ANY, YES, ANY], 'very-high', cont),
    L('very-high', [{ eq: 'very-high' }, ANY, ANY, ANY], 'very-high', cont),
    L('high', [{ eq: 'high' }, ANY, ANY, ANY], 'high', cont),
    L('moderate', [{ eq: 'moderate' }, ANY, ANY, ANY], 'moderate', close),
    L('low', [ANY, ANY, ANY, ANY], 'low', close),
  ],
};

/** A planned Close raises the follow-up "in-home safety assessment required" (code table assessment-follow-up). */
export const FAMILY_RISK_REASSESSMENT_FOLLOW_UP: DecisionTable = {
  key: 'assessment.family-risk-reassessment-follow-up',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['plannedClose'],
  outputs: ['followUp'],
  rules: [
    { id: 'close', when: [YES], then: { followUp: 'in-home-safety-assessment' } },
    { id: 'none', when: [ANY], then: { followUp: 'none' } },
  ],
};

export const FAMILY_RISK_REASSESSMENT_RULES = [
  FAMILY_RISK_REASSESSMENT_POINTS,
  FAMILY_RISK_REASSESSMENT_LEVEL,
  FAMILY_RISK_REASSESSMENT_FINAL,
  FAMILY_RISK_REASSESSMENT_FOLLOW_UP,
] as const;
