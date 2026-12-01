import type { FormDefinition } from '@ccwis/engine-forms';

/**
 * Generic safety and risk instruments shipped as product defaults. The reference used
 * state-specific safety and risk instruments (CLIENT-SPECIFIC); each agency loads its own instrument as a form
 * definition and decision table, and these defaults keep the flow testable.
 */
export const SAFETY_ASSESSMENT: FormDefinition = {
  key: 'cps-ir.safety-assessment',
  // CW-ASMT-010 (client): "Safety threats observed" is required — at least one threat, or "No safety
  // threats observed" (the first box carries the group's requirement, as in the meeting referral).
  version: 2,
  sections: [
    {
      key: 'threats',
      label: 'Safety threats observed',
      fields: [
        {
          key: 'threatsRequired',
          label: 'Safety threats observed (required):',
          type: 'guidance',
          text: 'Tick each threat observed, or "No safety threats observed".',
        },
        {
          key: 'threatViolence',
          label: 'Caregiver is violent or threatening',
          type: 'checkbox',
          required: true,
          requiredUnless: ['threatSupervision', 'threatBasicNeeds', 'threatSubstance', 'threatNone'],
          requiredMessage: 'Please select the safety threats observed, or No safety threats observed',
        },
        { key: 'threatSupervision', label: 'Child lacks adequate supervision', type: 'checkbox' },
        { key: 'threatBasicNeeds', label: 'Basic needs (food, shelter, medical) not met', type: 'checkbox' },
        { key: 'threatSubstance', label: "Caregiver's substance use prevents care", type: 'checkbox' },
        { key: 'threatNone', label: 'No safety threats observed', type: 'checkbox' },
        { key: 'threatNotes', label: 'Describe the threats observed', type: 'textarea' },
      ],
    },
    {
      key: 'decision',
      label: 'Safety decision',
      fields: [
        {
          key: 'decision',
          label: 'Safety decision',
          type: 'select',
          required: true,
          codeTable: 'safety-decision',
        },
        {
          key: 'planSummary',
          label: 'Safety plan summary',
          type: 'textarea',
          visibleWhen: { field: 'decision', equals: 'safe-with-plan' },
        },
      ],
    },
  ],
};

export const RISK_ASSESSMENT: FormDefinition = {
  key: 'cps-ir.risk-assessment',
  version: 1,
  sections: [
    {
      key: 'factors',
      label: 'Risk factors',
      fields: [
        {
          key: 'priorReports',
          label: 'Number of prior reports',
          type: 'number',
          min: 0,
          max: 50,
          required: true,
        },
        {
          key: 'youngestChildAge',
          label: 'Age of youngest child (years)',
          type: 'number',
          min: 0,
          max: 18,
          required: true,
        },
        { key: 'caregiverHistory', label: 'Caregiver has a history of maltreatment', type: 'checkbox' },
        { key: 'domesticViolence', label: 'Domestic violence in the household', type: 'checkbox' },
      ],
    },
    {
      key: 'level',
      label: 'Risk level',
      fields: [
        { key: 'riskLevel', label: 'Risk level', type: 'select', required: true, codeTable: 'risk-level' },
      ],
    },
  ],
};

export const CPS_IR_FORMS = [SAFETY_ASSESSMENT, RISK_ASSESSMENT] as const;

/** Option tables the instruments use, added to the code-table defaults. */
export const INSTRUMENT_CODE_TABLES = [
  {
    key: 'safety-decision',
    label: 'Safety decision',
    values: [
      { key: 'safe', label: 'Safe' },
      { key: 'safe-with-plan', label: 'Safe with a safety plan' },
      { key: 'unsafe', label: 'Unsafe' },
    ],
  },
  {
    key: 'risk-level',
    label: 'Risk level',
    values: [
      { key: 'low', label: 'Low' },
      { key: 'moderate', label: 'Moderate' },
      { key: 'high', label: 'High' },
      { key: 'very-high', label: 'Very high' },
    ],
  },
];
