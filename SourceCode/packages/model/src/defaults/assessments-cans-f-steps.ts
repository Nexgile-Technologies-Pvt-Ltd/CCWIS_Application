import type { FieldDefinition, SectionDefinition } from '@ccwis/engine-forms';
import { initiatedNow, prefilled } from './assessments-common.js';
import { FAMILY_TEXT, type Item, legend, ratedRows } from './assessments-cans-common.js';

/**
 * Increment 212 (212b.md, "CANS-F (Family, in-home services)"): steps 1–2 — Family And Youth
 * Information and Comprehensive Family Assessment — in the video's wording, with the generic
 * program names (child support agency, Temporary cash assistance, Food assistance).
 */

export const FAMILY_FUNCTIONING: readonly Item[] = [
  'Parental-Caregiver collaboration',
  'Relations among siblings',
  'Extended family relations',
  'Family conflict',
  'Family communication',
  'Family role appropriateness',
  'Safety',
  'Social Resources',
];

export const F_FAMILY = ratedRows('ff', FAMILY_FUNCTIONING, 'family');
export const F_RESOURCES = ratedRows('fr', ['Financial Resources', 'Residential stability'], 'family');

const text = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  maxLength: 4000,
});
const heading = (key: string, label: string, body?: string): FieldDefinition => ({
  key,
  label,
  type: 'guidance',
  ...(body ? { text: body } : {}),
});
const money = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'currency',
  min: 0,
  sensitivity: 'income',
});
const yesNo = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
});
const provider = (key: string, when: string): FieldDefinition => ({
  key,
  label: 'If yes, provider name?',
  type: 'text',
  maxLength: 200,
  visibleWhen: { field: when, equals: 'yes' },
});
const person = (optionsFrom: string, label: string): FieldDefinition => ({
  key: 'person',
  label,
  type: 'select',
  optionsFrom,
  required: true,
});
const fill = (key: string, label: string, attribute: string, editable = false): FieldDefinition => ({
  key,
  label,
  type: 'text',
  fillFrom: { column: 'person', attribute, ...(editable ? { editable } : {}) },
});

/** "Each step has the checkbox": one answer, asked on the first step. */
export const UNABLE_TO_LOCATE: FieldDefinition = {
  key: 'unableToLocate',
  label: 'The agency is unable to locate the family/child',
  type: 'checkbox',
};

const FAMILY_AND_YOUTH: readonly FieldDefinition[] = [
  UNABLE_TO_LOCATE,
  prefilled('hohName', 'Name of Head of Household/Family', 'case.headOfHousehold'),
  prefilled('hohId', 'Head of Household/Family ID#', 'case.number'),
  initiatedNow('assessedAt', 'Date'),
  {
    key: 'timeframe',
    label: 'Timeframe for Completion',
    type: 'select',
    codeTable: 'cans-f-timeframe',
    required: true,
    requiredMessage: 'Please select Timeframe for Completion',
  },
  heading('composition', 'FAMILY AND HOUSEHOLD COMPOSITION'),
  {
    key: 'adults',
    label: 'Caregiver/Adult',
    type: 'grid',
    addLabel: 'ADD ANOTHER',
    columns: [
      person('case.persons', 'Name'),
      fill('dob', 'DOB', 'dob'),
      fill('age', 'Age', 'age'),
      fill('relationship', 'Relationship', 'relationship'),
    ],
  },
  {
    key: 'youth',
    label: 'Children/Youth',
    type: 'grid',
    addLabel: 'ADD ANOTHER',
    columns: [
      person('case.children', 'Name'),
      fill('dob', 'DOB', 'dob'),
      fill('age', 'Age', 'age'),
      fill('school', 'School', 'school', true),
      fill('grade', 'Grade', 'grade', true),
      fill('relationship', 'Relationship', 'relationship'),
    ],
  },
  heading(
    'problems',
    "FAMILY'S PRESENTATION OF PROBLEMS",
    '(include specifics of problem, duration, & family’s proposed solution)',
  ),
  text('caregiverDescription', "Caregiver's Description"),
  text('childDescription', "Child's Description (identify each child's responses)"),
  text(
    'referral',
    'Reason and Source of Referral and Agency Perception of the Issues (include family issues identified by referral source)',
  ),
  {
    key: 'services',
    label: 'PAST AND CURRENT SERVICES',
    type: 'grid',
    addLabel: 'ADD ANOTHER',
    columns: [
      { key: 'service', label: 'Name of Service', type: 'text', maxLength: 200, required: true },
      {
        key: 'when',
        label: 'Current or Past?',
        type: 'select',
        codeTable: 'cans-current-past',
        required: true,
      },
    ],
  },
  { key: 'familyTree', label: 'Family Tree (attachment)', type: 'select', optionsFrom: 'case.documents' },
];

const FAMILY_ASSESSMENT: readonly FieldDefinition[] = [
  legend('familyFunctioning', 'Family Functioning', FAMILY_TEXT),
  ...F_FAMILY,
  text(
    'additionalFamily',
    'Additional Info on Family Functioning (Family Relationships, Safety/Discipline, Social Supports):',
  ),
  heading('income', 'INCOME (monthly amounts)'),
  money('incomeEmployment', 'Employment income (monthly total from all employment)'),
  money(
    'incomeChildSupport',
    'Child support (monthly amount via child support agency or directly from non-custodial parent)',
  ),
  money('incomeCashAssistance', 'Temporary cash assistance (monthly amount)'),
  money('incomeFoodAssistance', 'Food assistance (monthly amount)'),
  money('incomeUnemployment', 'Unemployment'),
  money('incomeOther', 'Other'),
  { key: 'incomeUnknown', label: 'Unknown', type: 'checkbox' },
  heading('insurance', 'HEALTH INSURANCE'),
  yesNo('caregiversInsured', 'Caregivers have health insurance?'),
  provider('caregiversInsurer', 'caregiversInsured'),
  yesNo('childrenInsured', 'Children have health insurance?'),
  provider('childrenInsurer', 'childrenInsured'),
  heading(
    'financialQuestion',
    'DOES THIS FAMILY NEED ASSISTANCE WITH FINANCIAL RESOURCES (e.g., budgeting, bill payment, debt, insurance)?',
  ),
  ...F_RESOURCES,
  { key: 'housing', label: 'Does this family own or rent?', type: 'radio', codeTable: 'cans-housing' },
  yesNo('transportation', 'Does this family have reliable transportation?'),
  text('homeConcerns', 'Explanation of concerns (related to the neighborhood or home):'),
];

export const F_STEPS_1_AND_2: readonly SectionDefinition[] = [
  { key: 'family', label: 'Family And Youth Information', icon: 'identification', fields: FAMILY_AND_YOUTH },
  {
    key: 'familyAssessment',
    label: 'Comprehensive Family Assessment',
    icon: 'home',
    fields: FAMILY_ASSESSMENT,
  },
];
