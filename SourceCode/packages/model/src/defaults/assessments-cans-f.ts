import type { FieldDefinition, FormDefinition, RatingSummaryConfig } from '@ccwis/engine-forms';
import { APPROVAL_FIELDS } from './assessments-common.js';
import {
  CHILD_RISK_BEHAVIOURS,
  FAMILY_TEXT,
  type Item,
  legend,
  ratedRow,
  ratedRows,
  ratingKeys,
  TRAUMA_EXPERIENCES,
} from './assessments-cans-common.js';
import { F_FAMILY, F_RESOURCES, F_STEPS_1_AND_2 } from './assessments-cans-f-steps.js';

/**
 * Increment 212 (212b.md): CANS-F (family, in-home services) — steps 3–6 and the form. The
 * caregiver and child assessments repeat per person; "No caregiver to identify" and the caregiver
 * contacts grid sit on their own step before the caregivers (a per-person step holds only the
 * entries, and an entry cannot hold a grid). When Risk Behaviors is rated 2 or more, the CANS child
 * risk behaviours list is shown in that child's entry.
 */

const CAREGIVER: readonly Item[] = [
  'Supervision',
  'Involvement with care',
  'Emotional responsiveness',
  'Knowledge',
  'Organization',
  'Boundaries',
  'Discipline',
];
/** Strength? = N/A. Mental Health is hidden at a frame boundary in the video; it is included. */
const CAREGIVER_NA: readonly Item[] = [
  'Post-traumatic Reactions',
  'Physical Health',
  'Mental Health',
  'Substance use',
  'Caregiver Criminal Behavior',
];
const ADVOCACY: readonly Item[] = [
  'Knowledge of family-child needs',
  'Knowledge of service options',
  'Knowledge of rights & responsibilities',
  'Ability to listen',
  'Ability to communicate',
  'Natural supports',
];
const PROFESSIONAL: readonly Item[] = [
  "Satisfaction with youth's living arrangement",
  "Satisfaction with youth's educational arrangement",
  'Satisfaction with service arrangement',
];
const ACCULTURATION: readonly Item[] = ['Language', 'Cultural Identity', 'Gender/Sexual Identity', 'Ritual'];
const CHILD_FUNCTIONING: readonly Item[] = [
  'Relationship with biological mother',
  'Relationship with biological father',
  'Relationship with primary caregiver',
  'Relationship with other family adults',
  'Relationship with siblings',
  'Medical/Physical',
  'Intellectual (IQ only)',
  'Autism Spectrum/PDD',
  'Speech Language Delay',
  'Social Functioning',
  'School Attendance',
  'School Achievement',
  'School Behavior',
  'Adjustment to Trauma',
  'Mental Health Needs',
];

const text = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  maxLength: 4000,
});

const F_CAREGIVER = [...ratedRows('cg', CAREGIVER, 'family'), ...ratedRows('cg', CAREGIVER_NA, 'family-na')];
const F_CAREGIVER_TRAUMA = ratedRows('ct', TRAUMA_EXPERIENCES, 'trauma');
const F_ADVOCACY = [...ratedRows('ca', ADVOCACY, 'family'), ...ratedRows('ps', PROFESSIONAL, 'family')];
const F_CULTURE = ratedRows('ac', ACCULTURATION, 'family');
const RISK = 'cfRiskBehaviors';
const F_CHILD = [
  ...ratedRows('cf', CHILD_FUNCTIONING, 'family'),
  ...ratedRow(RISK, 'Risk Behaviors (If >1 please complete Child Risk Behaviors Section)', 'family'),
];
const F_CHILD_RISK = ratedRows('rb', CHILD_RISK_BEHAVIOURS, 'family-na', {
  visibleWhen: { field: RISK, between: [2, 3] },
});
const F_CHILD_TRAUMA = ratedRows('tr', TRAUMA_EXPERIENCES, 'trauma');

const NEEDS = 'Actionable Needs';
const sources = (n: number) => {
  const family = { fields: ratingKeys([...F_FAMILY, ...F_RESOURCES, ...F_CULTURE]), suffix: ' - Family' };
  const caregiver = {
    section: 'caregivers',
    fields: ratingKeys([...F_CAREGIVER, ...F_ADVOCACY]),
    suffix: ' - Caregiver {n}',
  };
  const child = {
    section: 'children',
    fields: ratingKeys([...F_CHILD, ...F_CHILD_RISK]),
    suffix: ' - Child {n}',
  };
  return [[family], [caregiver], [child]][n] ?? [];
};

/** Increment 212: the actionable needs of a CANS-F (its result and a summary view). */
export const CANS_F_SUMMARY: RatingSummaryConfig = {
  rows: [
    {
      key: 'familyAction',
      label: 'Action Needed (Family)',
      group: NEEDS,
      values: [2],
      actionable: 'action',
      sources: sources(0),
    },
    {
      key: 'familyImmediate',
      label: 'Immediate/Intensive Action Needed (Family)',
      group: NEEDS,
      values: [3],
      actionable: 'immediate',
      sources: sources(0),
    },
    {
      key: 'caregiverAction',
      label: 'Action Needed (Caregiver)',
      group: NEEDS,
      values: [2],
      actionable: 'action',
      sources: sources(1),
    },
    {
      key: 'caregiverImmediate',
      label: 'Immediate/Intensive Action Needed (Caregiver)',
      group: NEEDS,
      values: [3],
      actionable: 'immediate',
      sources: sources(1),
    },
    {
      key: 'youthAction',
      label: 'Action Needed (Youth)',
      group: NEEDS,
      values: [2],
      actionable: 'action',
      sources: sources(2),
    },
    {
      key: 'youthImmediate',
      label: 'Immediate/Intensive Action Needed (Youth)',
      group: NEEDS,
      values: [3],
      actionable: 'immediate',
      sources: sources(2),
    },
  ],
};

export const CANS_F: FormDefinition = {
  key: 'cans.family',
  version: 1,
  stepper: true,
  ratingSummary: CANS_F_SUMMARY,
  sections: [
    ...F_STEPS_1_AND_2,
    {
      key: 'caregiverChoice',
      label: 'Caregivers',
      icon: 'account_box',
      fields: [
        { key: 'noCaregiver', label: 'No caregiver to identify', type: 'checkbox' },
        legend('caregiverLegend', 'Comprehensive Caregiver Assessment', FAMILY_TEXT),
        {
          key: 'caregiverContacts',
          label: 'Caregiver contacts',
          type: 'grid',
          addLabel: 'ADD ANOTHER',
          columns: [
            { key: 'caregiver', label: 'Caregiver', type: 'select', optionsFrom: 'case.persons' },
            { key: 'name', label: 'Name', type: 'text', maxLength: 200, required: true },
            { key: 'address', label: 'Address', type: 'text', maxLength: 300 },
            { key: 'phone', label: 'Phone Number', type: 'phone' },
            { key: 'relationship', label: 'Relationship', type: 'text', maxLength: 100 },
          ],
        },
      ],
    },
    {
      key: 'caregivers',
      label: 'Comprehensive Caregiver Assessment',
      icon: 'groups',
      required: true,
      requiredUnless: ['noCaregiver'],
      repeat: { persons: 'case.persons', personLabel: 'Caregiver', addLabel: 'ADD caregiver' },
      fields: [
        ...F_CAREGIVER,
        ...F_CAREGIVER_TRAUMA,
        text(
          'additionalCaregiver',
          'Additional Caregiver Info (Physical Health, Mental Health, Substance of Abuse, Legal-Marital Status):',
        ),
        ...F_ADVOCACY,
        text('additionalAdvocacy', 'Additional Caregiver Advocacy Info:'),
      ],
    },
    {
      key: 'culture',
      label: 'Family Culture Assessment',
      icon: 'public',
      fields: [
        legend('acculturation', 'Acculturation', FAMILY_TEXT),
        ...F_CULTURE,
        text('additionalAcculturation', 'Additional Acculturation info:'),
      ],
    },
    {
      key: 'children',
      label: 'Comprehensive Child Assessment',
      icon: 'people',
      required: true,
      repeat: { persons: 'case.children', personLabel: 'Child', addLabel: 'ADD child' },
      fields: [
        ...F_CHILD,
        ...F_CHILD_RISK,
        ...F_CHILD_TRAUMA,
        text('additionalChild', 'Additional Child Information:'),
      ],
    },
    {
      key: 'approval',
      label: 'Approval',
      icon: 'verified_user',
      approval: true,
      fields: [
        legend(
          'recommendations',
          'RECOMMENDATIONS',
          'Develop service plan to build on strengths and address areas of family, caregiver and youth ' +
            'needs. (Strengths can assist in addressing need areas, or present opportunities to promote ' +
            'healthy development.)',
        ),
        {
          key: 'furtherServices',
          label: 'Does this family require further services?',
          type: 'radio',
          codeTable: 'yes-no',
          required: true,
        },
        ...APPROVAL_FIELDS,
        {
          key: 'caseworkerSignatureDate',
          label: 'Caseworker Signature Date',
          type: 'date',
          required: true,
          requiredMessage: 'Please select Caseworker Signature Date',
        },
      ],
    },
  ],
};
