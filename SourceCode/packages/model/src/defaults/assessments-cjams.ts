import { MFIRA, MFIRA_FINAL, MFIRA_LEVEL, MFIRA_POINTS } from './assessments-mfira.js';
import { SAFE_C_DECISION } from './assessments-safe-c-plan.js';
import { SAFE_C, SAFE_C_OHP } from './assessments-safe-c.js';
import { registeredForms } from './assessments-forms.index.js';
import {
  PADS_REFERRAL,
  SCREENING_PADS_CODE_TABLES,
  SUBSTANCE_SCREEN_OFFICES,
} from './assessments-screening.js';
import { QYIT_REFERRAL, SCREENING_YOUTH_CODE_TABLES } from './assessments-screening-youth.js';
import {
  ASSESSMENT_LIFECYCLE_CODE_TABLES,
  ASSESSMENT_LIFECYCLE_RULES,
  ASSESSMENT_REQUIRED_DOCUMENTS,
  ASSESSMENT_TIMEFRAMES,
} from './assessments-lifecycle.js';
import { ASSESSMENT_CATALOGUE, TEMPLATE_PLACEHOLDER_FORMS } from './assessments-templates.js';
import { SAFETY_RISK_CODE_TABLES, SAFETY_RISK_RULES } from './assessments-safety-risk.js';
import { INSTRUMENTS_212_CODE_TABLES, INSTRUMENTS_212_RULES } from './assessments-instruments-212.js';
import {
  INSTRUMENTS_207_208_CODE_TABLES,
  INSTRUMENTS_207_208_RULES,
} from './assessments-instruments-207-208.js';
import {
  INSTRUMENTS_209_210_CODE_TABLES,
  INSTRUMENTS_209_210_RULES,
} from './assessments-instruments-209-210.js';
import { ASSESSMENT_FOLLOW_UP_TASK_RULES } from './assessments-follow-up-tasks.js';

export {
  ASSESSMENT_CATALOGUE,
  MFIRA,
  MFIRA_FINAL,
  MFIRA_LEVEL,
  MFIRA_POINTS,
  SAFE_C,
  SAFE_C_DECISION,
  SAFE_C_OHP,
};
export { CJAMS_TEMPLATES, formOf } from './assessments-templates.js';
export * from './assessments-safety-risk.js';
export { FAMILY_RISK_FINAL, FAMILY_RISK_LEVEL, FAMILY_RISK_POINTS } from './assessments-family-risk.js';
export {
  FAMILY_RISK_REASSESSMENT_FINAL,
  FAMILY_RISK_REASSESSMENT_FOLLOW_UP,
  FAMILY_RISK_REASSESSMENT_LEVEL,
  FAMILY_RISK_REASSESSMENT_POINTS,
} from './assessments-family-risk-reassessment.js';
export * from './assessments-follow-up-tasks.js';
export { OUT_OF_HOME_INFLUENCES, SAFETY_OUT_OF_HOME_DECISION } from './assessments-safety-out-of-home.js';
export { ASSESSMENT_REQUIRED_DOCUMENTS, ASSESSMENT_TIMEFRAMES };
// Increment 212: the CANS out-of-home, CANS-F and domestic violence lethality forms.
export { CANS_F } from './assessments-cans-f.js';
export { CANS_OHP, CANS_QI_RULE } from './assessments-cans-ohp.js';
export {
  DV_LETHALITY,
  DV_LETHALITY_LEVEL,
  DV_LETHALITY_POINTS,
  DV_LETHALITY_RESULT,
} from './assessments-dv-lethality.js';
export {
  ASSESSMENT_FORM_REGISTRY,
  type AssessmentFormEntry,
  registeredFormKey,
} from './assessments-forms.index.js';

/**
 * CJAMS assessments (increment 91; CPS-IR and In-Home Services training videos and the CJAMS
 * screen-to-column mapping): SAFE-C (safety assessment for every child) and MFIRA (Maryland family
 * initial risk assessment), as product-default forms with their decisions in decision tables. The
 * instruments are Maryland's: an agency replaces them, or their weights, through configuration.
 *
 * The MFIRA item weights are not in the sources (the instrument is licensed): the defaults below are
 * PLACEHOLDERS, marked as such, for an agency to replace with its licensed weights.
 */

export const ASSESSMENT_CJAMS_RULES = [
  SAFE_C_DECISION,
  MFIRA_POINTS,
  MFIRA_LEVEL,
  MFIRA_FINAL,
  ASSESSMENT_CATALOGUE,
  // Increment 201: timeframes by program area and the required-documents checklists.
  ...ASSESSMENT_LIFECYCLE_RULES,
  // Increment 211: the rebuilt safety and risk instruments' scores, levels and decisions.
  ...SAFETY_RISK_RULES,
  // Increment 212: lethality scoring and the CANS QI box rule.
  ...INSTRUMENTS_212_RULES,
  // Increments 207 and 208: the best interest follow-up, life skills averages and youth ages.
  ...INSTRUMENTS_207_208_RULES,
  // Increments 209-210: the placement instruments' follow-ups and the accept assignment (Q3).
  ...INSTRUMENTS_209_210_RULES,
  // Increment 205: follow-ups become due items (template, days and owner) and the CANS reminder.
  ...ASSESSMENT_FOLLOW_UP_TASK_RULES,
  // Increment 206: the screening referral rules and the substance-screen office list (Q2).
  PADS_REFERRAL,
  QYIT_REFERRAL,
  SUBSTANCE_SCREEN_OFFICES,
] as const;
// Increment 154: a placeholder form for each template whose form the videos never open.
// Increment 201: the registered forms come from the form registry (assessments-forms.index.ts).
export const ASSESSMENT_CJAMS_FORMS = [...registeredForms(), ...TEMPLATE_PLACEHOLDER_FORMS] as const;

const list = (key: string, label: string, values: [string, string][]) => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});
export const ASSESSMENT_CJAMS_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  ...ASSESSMENT_LIFECYCLE_CODE_TABLES,
  ...SAFETY_RISK_CODE_TABLES,
  ...INSTRUMENTS_212_CODE_TABLES,
  ...INSTRUMENTS_207_208_CODE_TABLES,
  ...INSTRUMENTS_209_210_CODE_TABLES,
  ...SCREENING_PADS_CODE_TABLES,
  ...SCREENING_YOUTH_CODE_TABLES,
  list('safe-c-decision', 'Safety assessment decision', [
    // Increment 146: CJAMS wording (CPS-IR video v1 @47m54s).
    ['safe', 'Child Is Safe (Influences 1-18 Marked No)'],
    [
      'conditionally-safe-plan',
      'Child Is Conditionally Safe (Any Influences 1-16 Is Checked And There Is A Completed Safety Plan That Is Signed By All Parties)',
    ],
    [
      'conditionally-safe-staffing',
      "Child Is Conditionally Safe (Any Influences 17-18 Is Checked 'Yes' All Actions In A Required Case Staffing Have Been Implemented)",
    ],
    ['unsafe', 'Child Is Unsafe'],
  ]),
  list('mfira-current-report', 'Current report is for', [
    ['neglect', 'Neglect'],
    ['abuse', 'Abuse'],
    ['both', 'Both'],
    ['other', 'Other (ROH, ROA, voluntary/self-referral)'],
  ]),
  list('mfira-count', 'How many', [
    ['none', 'None'],
    ['one', 'One'],
    ['two', 'Two'],
    ['three-plus', 'Three or More'],
  ]),
  list('mfira-children-involved', 'Children involved', [
    ['zero-to-three', 'Zero, one, two, or three'],
    ['four-plus', 'Four or more'],
  ]),
  list('mfira-youngest', 'Age of youngest child', [
    ['two-plus', '2 or older'],
    ['under-2', 'Under 2'],
  ]),
  list('mfira-child-characteristics', 'Characteristics of children', [
    ['medically-fragile', 'Medically fragile/failure to thrive'],
    ['positive-toxicology', 'Positive toxicology screen at birth'],
    ['physical-disability', 'Physical disability'],
    ['developmental-disability', 'Developmental disability'],
    ['delinquency', 'Delinquency history'],
    ['mental-health', 'Mental health/behavior problems'],
    ['none', 'None of the above'],
  ]),
  list('mfira-caregiver-assessment', "Caregiver's assessment of the incident", [
    ['blames-child', 'Blames child'],
    ['justifies', 'Justifies maltreatment of the child'],
    ['none', 'None of the above'],
  ]),
  list('mfira-caregiver-characteristics', 'Caregiver characteristics', [
    ['insufficient-support', 'Provides insufficient emotional/psychological support'],
    ['excessive-discipline', 'Employs excessive/inappropriate discipline'],
    ['domineering', 'Domineering caregiver'],
    ['none', 'None of the above'],
  ]),
  list('mfira-treatment', 'Problem and treatment', [
    ['no', 'No'],
    ['in-treatment', 'Yes, currently in treatment'],
    ['not-engaged', 'Yes, not engaged in treatment'],
    ['unknown', 'Yes, treatment status unknown'],
  ]),
  // Increment 147: items 11 and 12 split as the video shows (v1 @53m30s).
  list('mfira-treatment-status', 'Treatment status', [
    ['in-treatment', 'Currently in treatment'],
    ['not-engaged', 'Not engaged in treatment'],
    ['unknown', 'Unknown treatment status'],
  ]),
  list('mfira-substance', 'Alcohol or drugs', [
    ['alcohol', 'Alcohol'],
    ['drugs', 'Drugs'],
  ]),
  // The video never opens the member grid's Primary Caregiver drop-down (open question).
  list('mfira-caregiver', 'Primary caregiver', [
    ['primary', 'Primary caregiver'],
    ['secondary', 'Secondary caregiver'],
  ]),
  list('mfira-secondary', 'Secondary caregiver', [
    ['none', 'No secondary caregiver'],
    ['no', 'No'],
    ['yes', 'Yes'],
  ]),
  list('mfira-housing', 'Housing', [
    ['unsafe', 'Current housing physically unsafe'],
    ['homeless', 'Homeless at time CPS response began'],
    ['safe', 'Family has housing that is physically safe'],
  ]),
  list('mfira-criminal', 'Criminal history', [
    ['none', 'None'],
    ['arrest', 'Arrest'],
    ['conviction', 'Conviction'],
    ['felony', 'Felony conviction'],
  ]),
];

// Demo validation, video 9: the youth-only instruments and their ages (the API checks them on send).
export { LIFE_SKILLS, YOUTH_AGES } from './assessments-transition.js';
export { SILA_APPLICATION } from './assessments-transition-sila.js';
