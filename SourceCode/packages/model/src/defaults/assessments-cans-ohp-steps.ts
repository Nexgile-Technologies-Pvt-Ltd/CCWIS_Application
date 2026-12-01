import type { FieldDefinition, SectionDefinition } from '@ccwis/engine-forms';
import { initiatedNow, prefilled } from './assessments-common.js';
import {
  CHILD_RISK_BEHAVIOURS,
  type Item,
  legend,
  NEEDS_TEXT,
  ratedRows,
  STRENGTHS_TEXT,
  TRAUMA_EXPERIENCES,
  TRAUMA_TEXT,
} from './assessments-cans-common.js';

/**
 * Increment 212 (212b.md, "CANS – Out-of-Home Placement Service"): steps 1–4 — Face Sheet & Life
 * Domain, Child Needs and Behavior, Culture Factors and Trauma — in the video's wording.
 */

export const LIFE_DOMAIN: readonly Item[] = [
  'Family',
  'Living Situation',
  'Social Functioning-Peer',
  'Social Functioning-Adult',
  [
    'Medical/Physical',
    [
      'Life Threat',
      'Chronicity',
      'Diagnostic Complexity',
      'Emotional Response',
      'Impairment in Functioning',
      'Treatment Involvement',
      'Family Stress',
      'Intensity of Treatment',
      'Organizational Complexity',
    ],
  ],
  'Juvenile Justice',
  'Enuresis/Encopresis',
  'Sleeping',
  'Intellectual (IQ only)',
  'Autism Spectrum/PPD',
  'Recreational',
  'Legal (juvenile services/criminal court)',
  'Judgement/Decision Making',
  'Sexual Development',
  'Job Functioning',
  'School Attendance',
  'School Achievement',
  'School Behavior',
];

export const CHILD_STRENGTHS: readonly Item[] = [
  'Family Environment',
  'Educational Environment',
  'Spiritual/Religious',
  'Community Life',
  'Relationship Permanence',
  'Natural Supports (i.e., unpaid)',
  'Interpersonal Skills Peer',
  'Interpersonal Skills Non-caregiver Adult',
  'Optimism',
  'Talent/Interests',
  'Cultural Identity',
  'Youth Involvement w/ Care Planning',
  'Resiliency (History)',
  'Vocational Preferences & Skills',
  'Resourcefulness (History)',
];

export const CHILD_BEHAVIOUR: readonly Item[] = [
  'Psychosis',
  'Attention Deficit/Impulse Control',
  'Depression/Mood Disorder',
  'Anxiety',
  'Oppositional Behavior',
  'Conduct/Antisocial Behavior',
  'Substance Abuse',
  'Eating Disturbance',
  'Anger Control',
  'Attachment Difficulties',
  'Adjustment to Trauma',
];

export const CULTURE_FACTORS: readonly Item[] = [
  'Language',
  'Ritual',
  'Gender/Sexual Identity',
  'Culture Stress',
];

export const TRAUMA_SYMPTOMS: readonly Item[] = [
  'Traumatic Grief/Separation',
  'Re-experiencing',
  'Avoidance',
  'Numbing',
  'Affect Dysregulation',
  'Dissociation',
];

export const OHP_LIFE_DOMAIN = ratedRows('ld', LIFE_DOMAIN, 'need');
export const OHP_STRENGTHS = ratedRows('st', CHILD_STRENGTHS, 'strength');
export const OHP_BEHAVIOUR = ratedRows('be', CHILD_BEHAVIOUR, 'need');
export const OHP_RISK = ratedRows('rb', CHILD_RISK_BEHAVIOURS, 'need');
export const OHP_CULTURE = ratedRows('cu', CULTURE_FACTORS, 'need');
export const OHP_TRAUMA = ratedRows('tr', TRAUMA_EXPERIENCES, 'trauma');
export const OHP_SYMPTOMS = ratedRows('ts', TRAUMA_SYMPTOMS, 'need');

const FACE_SHEET: readonly FieldDefinition[] = [
  { key: 'faceSheetHeading', label: 'FACE SHEET', type: 'guidance' },
  initiatedNow('initiatedAt', 'Date Time Assessment Initiated'),
  {
    key: 'assessmentType',
    label: 'Assessment Type',
    type: 'select',
    codeTable: 'cans-assessment-type',
    required: true,
    requiredMessage: 'Please select Assessment Type',
  },
  {
    key: 'child',
    label: 'Name of the Child',
    type: 'grid',
    addLabel: 'Add child',
    minRows: 1,
    requiredMessage: 'Please select Name of the Child',
    columns: [
      {
        key: 'person',
        label: 'Name of the Child',
        type: 'select',
        optionsFrom: 'case.children',
        required: true,
      },
      { key: 'age', label: 'Age', type: 'text', fillFrom: { column: 'person', attribute: 'age' } },
    ],
  },
  {
    key: 'meetings',
    label: 'Date of Meeting',
    type: 'grid',
    addLabel: 'ADD ANOTHER',
    columns: [{ key: 'meetingOn', label: 'Date of Meeting', type: 'date', required: true }],
  },
  prefilled('caseWorkerName', 'Case Worker Name', 'user.name'),
];

export const OHP_STEPS_1_TO_4: readonly SectionDefinition[] = [
  {
    key: 'faceSheet',
    label: 'Face Sheet & Life Domain',
    icon: 'identification',
    fields: [...FACE_SHEET, legend('lifeDomain', 'LIFE DOMAIN FUNCTIONING', NEEDS_TEXT), ...OHP_LIFE_DOMAIN],
  },
  {
    key: 'childNeeds',
    label: 'Child Needs and Behavior',
    icon: 'assessment',
    fields: [
      legend('strengths', 'CHILD AND ENVIRONMENT STRENGTHS', STRENGTHS_TEXT),
      ...OHP_STRENGTHS,
      legend('behaviour', 'CHILD BEHAVIOR/EMOTIONAL NEEDS', NEEDS_TEXT),
      ...OHP_BEHAVIOUR,
      legend('risk', 'CHILD RISK BEHAVIOURS', NEEDS_TEXT),
      ...OHP_RISK,
    ],
  },
  {
    key: 'culture',
    label: 'Culture Factors',
    icon: 'public',
    fields: [legend('cultureLegend', 'CULTURE FACTORS', NEEDS_TEXT), ...OHP_CULTURE],
  },
  {
    key: 'trauma',
    label: 'Trauma',
    icon: 'local_hospital',
    fields: [
      legend('traumaLegend', 'TRAUMA EXPERIENCES (OVER LIFETIME)', TRAUMA_TEXT),
      ...OHP_TRAUMA,
      legend('symptomsLegend', 'TRAUMA STRESS SYMPTOMS', NEEDS_TEXT),
      ...OHP_SYMPTOMS,
    ],
  },
];
