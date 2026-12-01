import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition, RatingSummaryConfig } from '@ccwis/engine-forms';
import { APPROVAL_FIELDS } from './assessments-common.js';
import { CAREGIVER_ITEMS, legend, NEEDS_TEXT, ratedRows, ratingKeys } from './assessments-cans-common.js';
import {
  OHP_BEHAVIOUR,
  OHP_CULTURE,
  OHP_LIFE_DOMAIN,
  OHP_RISK,
  OHP_STEPS_1_TO_4,
  OHP_STRENGTHS,
  OHP_SYMPTOMS,
  OHP_TRAUMA,
} from './assessments-cans-ohp-steps.js';

/**
 * Increment 212 (212b.md): CANS – Out-of-Home Placement Service, per child — steps 5–7 (current
 * caregivers per person, permanency plan caregivers, approval) and the CANS Summary Sheet (a
 * read-only computed view of the approved CANS: the form's `ratingSummary`).
 *
 * The video's step 8 (the summary sheet) follows Approval there; a stepper form ends with Approval,
 * so the sheet is the shared read-only view instead. "No caregiver to identify" is its own step
 * because a per-person step holds only the entries.
 */

const CURRENT_CAREGIVER = ratedRows('cg', CAREGIVER_ITEMS, 'need');
const PERMANENCY_CAREGIVER = ratedRows('pp', CAREGIVER_ITEMS, 'need');

const QI_FIELDS: readonly FieldDefinition[] = [
  {
    key: 'qiHeading',
    label: 'For Use By Qualified Individual (QI) Only',
    type: 'guidance',
    text:
      'The Service Intensity Need Level and the QRTP Recommendation are worked out from the CANS ' +
      'by the agency rule. A Qualified Individual may enter them instead.',
  },
  {
    key: 'qiServiceIntensity',
    label: 'Service Intensity Need Level (QI entry)',
    type: 'select',
    codeTable: 'cans-service-intensity',
  },
  {
    key: 'qiQrtp',
    label: 'QRTP Recommendation (QI entry)',
    type: 'select',
    codeTable: 'cans-qrtp-recommendation',
  },
];

const YOUTH_NEEDS = ratingKeys([
  ...OHP_LIFE_DOMAIN,
  ...OHP_BEHAVIOUR,
  ...OHP_RISK,
  ...OHP_CULTURE,
  ...OHP_SYMPTOMS,
]);
const CAREGIVER_SOURCES = [
  { section: 'permanency', fields: ratingKeys(PERMANENCY_CAREGIVER), suffix: ' - PP{n}' },
  { section: 'currentCaregivers', fields: ratingKeys(CURRENT_CAREGIVER), suffix: ' - CCG' },
];
const STRENGTHS = [{ fields: ratingKeys(OHP_STRENGTHS) }];
const NEEDS = 'Actionable Needs';

/**
 * The CANS Summary Sheet rows. OPEN QUESTION: the video does not show which items make the
 * "Emerging Adult" rows, so they list nothing until the product owner answers.
 */
export const CANS_SUMMARY: RatingSummaryConfig = {
  rows: [
    {
      key: 'centerpiece',
      label: 'Centerpiece of the Plan',
      group: 'USEFUL STRENGTH',
      values: [0],
      sources: STRENGTHS,
    },
    {
      key: 'strengthUsed',
      label: 'Strength used in the Plan',
      group: 'USEFUL STRENGTH',
      values: [1],
      sources: STRENGTHS,
    },
    {
      key: 'strengthDevelop',
      label: 'Consider Strength Development',
      group: 'POTENTIAL STRENGTHS TO DEVELOP/BUILD',
      values: [2],
      sources: STRENGTHS,
    },
    {
      key: 'strengthBuild',
      label: 'No Strength, Consider Building',
      group: 'POTENTIAL STRENGTHS TO DEVELOP/BUILD',
      values: [3],
      sources: STRENGTHS,
    },
    {
      key: 'traumaExperiences',
      label: 'Trauma experiences',
      group: 'TRAUMA EXPERIENCES (OVER LIFETIME)',
      values: [1],
      sources: [{ fields: ratingKeys(OHP_TRAUMA) }],
    },
    {
      key: 'youthAction',
      label: 'Action Needed (Youth)',
      group: NEEDS,
      values: [2],
      actionable: 'action',
      sources: [{ fields: YOUTH_NEEDS }],
    },
    {
      key: 'youthImmediate',
      label: 'Immediate/Intensive Action Needed (Youth)',
      group: NEEDS,
      values: [3],
      actionable: 'immediate',
      sources: [{ fields: YOUTH_NEEDS }],
    },
    {
      key: 'emergingAdultAction',
      label: 'Emerging Adult Action Needed',
      group: NEEDS,
      values: [2],
      actionable: 'action',
      sources: [],
    },
    {
      key: 'emergingAdultImmediate',
      label: 'Emerging Adult Immediate/Intensive Action Needed',
      group: NEEDS,
      values: [3],
      actionable: 'immediate',
      sources: [],
    },
    {
      key: 'caregiverAction',
      label: 'Action Needed (Caregiver)',
      group: NEEDS,
      values: [2],
      actionable: 'action',
      sources: CAREGIVER_SOURCES,
    },
    {
      key: 'caregiverImmediate',
      label: 'Immediate/Intensive Action Needed (Caregiver)',
      group: NEEDS,
      values: [3],
      actionable: 'immediate',
      sources: CAREGIVER_SOURCES,
    },
  ],
  rule: {
    label: 'For Use By Qualified Individual (QI) Only',
    table: 'assessment.cans-qi',
    outputs: [
      {
        key: 'serviceIntensity',
        label: 'Service Intensity Need Level',
        codeTable: 'cans-service-intensity',
        manual: 'qiServiceIntensity',
      },
      { key: 'qrtp', label: 'QRTP Recommendation', codeTable: 'cans-qrtp-recommendation', manual: 'qiQrtp' },
    ],
  },
};

/**
 * The QI box rule. OPEN QUESTION (product owner): the video does not show how the Service Intensity
 * Need Level and the QRTP Recommendation are derived. Every row is a PLACEHOLDER for the agency to
 * replace; it never recommends a QRTP (the QI enters that by hand).
 */
const ANY = { any: true } as const;
export const CANS_QI_RULE: DecisionTable = {
  key: 'assessment.cans-qi',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['youthImmediate', 'youthAction', 'caregiverImmediate', 'caregiverAction'],
  outputs: ['serviceIntensity', 'qrtp'],
  rules: [
    {
      id: 'placeholder-high',
      when: [{ gte: 2 }, ANY, ANY, ANY],
      then: { serviceIntensity: 'high', qrtp: 'not-recommended' },
    },
    {
      id: 'placeholder-moderate-immediate',
      when: [{ gte: 1 }, ANY, ANY, ANY],
      then: { serviceIntensity: 'moderate', qrtp: 'not-recommended' },
    },
    {
      id: 'placeholder-moderate-action',
      when: [ANY, { gte: 3 }, ANY, ANY],
      then: { serviceIntensity: 'moderate', qrtp: 'not-recommended' },
    },
    {
      id: 'placeholder-low',
      when: [ANY, ANY, ANY, ANY],
      then: { serviceIntensity: 'low', qrtp: 'not-recommended' },
    },
  ],
};

export const CANS_OHP: FormDefinition = {
  key: 'cans.out-of-home',
  version: 1,
  stepper: true,
  ratingSummary: CANS_SUMMARY,
  sections: [
    ...OHP_STEPS_1_TO_4,
    {
      key: 'caregiverChoice',
      label: 'Current Caregiver',
      icon: 'account_box',
      fields: [
        { key: 'noCaregiver', label: 'No caregiver to identify', type: 'checkbox' },
        {
          key: 'caregiverHint',
          label: 'Caregiver List',
          type: 'guidance',
          text:
            'Select Caregiver from Person In-Household/Other (OR) Select Caregiver from Collateral, ' +
            'then rate the CURRENT CAREGIVER NEEDS & STRENGTHS in the next step.',
        },
        legend('caregiverLegend', 'CURRENT CAREGIVER NEEDS & STRENGTHS', NEEDS_TEXT),
      ],
    },
    {
      key: 'currentCaregivers',
      label: 'Current Caregiver Needs & Strengths',
      icon: 'groups',
      required: true,
      requiredUnless: ['noCaregiver'],
      repeat: { persons: 'case.persons', personLabel: 'Caregiver', addLabel: 'ADD caregiver' },
      fields: CURRENT_CAREGIVER,
    },
    {
      key: 'permanency',
      label: 'Permanency Plan',
      icon: 'home',
      required: true,
      repeat: {
        persons: 'case.persons',
        personLabel: 'Permanency Plan Caregiver',
        addLabel: 'Add permanency plan caregiver',
      },
      fields: [
        { key: 'firstName', label: 'Caregiver First Name', type: 'text', maxLength: 100 },
        { key: 'lastName', label: 'Caregiver Last Name', type: 'text', maxLength: 100 },
        {
          key: 'relationship',
          label: 'Caregiver Relationship to Youth',
          type: 'text',
          fillFrom: { column: 'person', attribute: 'relationship' },
        },
        ...PERMANENCY_CAREGIVER,
      ],
    },
    {
      key: 'approval',
      label: 'Approval',
      icon: 'verified_user',
      approval: true,
      fields: [...APPROVAL_FIELDS, ...QI_FIELDS],
    },
  ],
};
