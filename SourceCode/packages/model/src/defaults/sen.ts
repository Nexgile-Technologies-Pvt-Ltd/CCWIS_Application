import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import {
  PLAN_OF_SAFE_CARE,
  POSC_CODE_TABLES,
  SAFE_CARE_PLAN,
  SAFE_CARE_SETTINGS,
} from './plan-of-safe-care.js';
import { PADS } from './assessments-screening.js';

export { PLAN_OF_SAFE_CARE, SAFE_CARE_PLAN } from './plan-of-safe-care.js';

/**
 * Substance-exposed newborn (model2.json `sen-case`; CAPTA Plan of Safe Care; MN FR10; increment 17),
 * built almost entirely from configuration: an intake purpose (`intake.report-workflow`) with its
 * details form opens a service case of type `sen` (`casework.case-config`), whose closure needs an
 * approved Plan of Safe Care. The PADS caregiver screening and the plan are forms.
 */
export const SEN_DETAILS: FormDefinition = {
  key: 'sen.details',
  version: 1,
  sections: [
    {
      key: 'notification',
      label: 'Notification',
      fields: [
        {
          key: 'notifier',
          label: 'Who notified the agency',
          type: 'select',
          required: true,
          codeTable: 'sen-notifier',
        },
        { key: 'facility', label: 'Hospital or birthing facility', type: 'text', required: true },
        { key: 'birthDate', label: "Infant's date of birth", type: 'date', required: true },
        { key: 'toxicologyDate', label: 'Date of the toxicology result', type: 'date' },
        {
          key: 'substance',
          label: 'Main substance',
          type: 'select',
          required: true,
          codeTable: 'sen-substance',
        },
        {
          key: 'prescribed',
          label: 'The substance was prescribed (for example medication-assisted treatment)',
          type: 'checkbox',
        },
        // Increment 27 (Q17-1): a notification screened out as notification only still needs a plan.
        {
          key: 'pocReferral',
          label: 'Plan of Safe Care referred to (notification only)',
          type: 'text',
        },
      ],
    },
  ],
};

/**
 * The caregiver screening (reference PADS form): increment 206 replaced the four-field form with the
 * Caregiver Substance Use Screening, `casework.pads` version 2 (assessments-screening.ts).
 */
export { PADS };

export const SEN_CODE_TABLES: readonly CodeTableDefault[] = [
  ...POSC_CODE_TABLES,
  {
    key: 'sen-notifier',
    label: 'Who notified',
    values: [
      { key: 'hospital', label: 'Hospital or birthing facility' },
      { key: 'health-provider', label: 'Other health care provider' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'sen-substance',
    label: 'Substance',
    values: [
      { key: 'alcohol', label: 'Alcohol' },
      { key: 'opioids', label: 'Opioids' },
      { key: 'methamphetamine', label: 'Methamphetamine or other stimulants' },
      { key: 'cannabis', label: 'Cannabis' },
      { key: 'cocaine', label: 'Cocaine' },
      { key: 'multiple', label: 'More than one substance' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'pads-result',
    label: 'Caregiver substance use screening result',
    values: [
      { key: 'no-indication', label: 'No indication of a substance use problem' },
      { key: 'refer-assessment', label: 'Refer for a full substance use assessment' },
      { key: 'in-treatment', label: 'Already in treatment' },
    ],
  },
  {
    key: 'sen-treatment',
    label: 'Treatment',
    values: [
      { key: 'none-needed', label: 'None needed' },
      { key: 'referred', label: 'Referred' },
      { key: 'engaged', label: 'Engaged in treatment' },
      { key: 'medication-assisted', label: 'Medication-assisted treatment' },
      { key: 'declined', label: 'Declined' },
    ],
  },
];

export const SEN_WORKFLOWS = [SAFE_CARE_PLAN] as const;
export const SEN_FORMS = [SEN_DETAILS, PADS, PLAN_OF_SAFE_CARE] as const;

/**
 * What a screen-out reason needs on the report first (Q17-1, increment 27): a substance-exposed
 * newborn notification screened out as notification only still names where the Plan of Safe Care
 * was referred (CAPTA).
 */
export const SCREEN_OUT_REQUIREMENTS: DecisionTable = {
  key: 'intake.screen-out-requirements',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['reason'],
  outputs: ['detailsField', 'message'],
  rules: [
    {
      id: 'sen-notification-only',
      when: [{ eq: 'sen-notification-only' }],
      then: {
        detailsField: 'pocReferral',
        message: 'Record where the Plan of Safe Care was referred before screening out as notification only.',
      },
    },
    { id: 'other', when: [{ any: true }], then: { detailsField: '', message: '' } },
  ],
};

export const SEN_RULES = [SCREEN_OUT_REQUIREMENTS, SAFE_CARE_SETTINGS] as const;
