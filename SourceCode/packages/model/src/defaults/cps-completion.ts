import type { Condition, DecisionTable } from '@ccwis/engine-rules';
import type { FormDefinition } from '@ccwis/engine-forms';
import {
  COMPLETION_REQUIRED,
  CPS_FINDINGS_CJAMS_CODE_TABLES,
  FINDING_NEGLECT_INDICATED,
} from './cps-findings-cjams.js';

const ANY: Condition = { any: true };

/**
 * CPS findings and completion (increment 90; CJAMS CPS-IR "Investigation findings" and "Decision"
 * tabs from the training videos). The statutory text of a finding (CJAMS quotes the Maryland Family
 * Law article and COMAR) is CLIENT-SPECIFIC: the product ships a generic elements form that an agency
 * replaces with its statute through configuration.
 */

/** The elements a finding is tested against (CJAMS "NEGLECT INDICATED" pop-up, generic default). */
export const FINDING_ELEMENTS: FormDefinition = {
  key: 'cps-ir.finding-elements',
  version: 1,
  sections: [
    {
      key: 'elements',
      label: 'Elements of the finding',
      fields: [
        {
          key: 'responsiblePerson',
          label:
            'The alleged maltreator is a parent, caregiver or household member responsible for the child',
          type: 'checkbox',
        },
        { key: 'actOrOmission', label: 'The act or failure to act occurred as alleged', type: 'checkbox' },
        { key: 'harm', label: 'Harm to the child', type: 'radio', codeTable: 'finding-harm', required: true },
        {
          key: 'evidence',
          label: 'How the evidence meets each element',
          type: 'textarea',
          required: true,
          maxLength: 8000,
        },
      ],
    },
  ],
};

/**
 * CJAMS investigation findings: the ten explanation narratives, one set per victim, maltreatment type
 * and alleged maltreator (increment 153: the CJAMS headings and their guidance, v1 @65m12s–67m56s).
 */
const EXPLANATIONS: readonly [string, string][] = [
  ['victims', 'Alleged Victim(s) Explanation: (account of what occurred)'],
  ['siblings', 'Sibling(s) Explanation: (account of what occurred)'],
  ['parents', 'Parent/Legal Guardian(s) Explanation: (account of what occurred)'],
  ['maltreator', "Alleged Maltreator's Explanation: (account of what occurred)"],
  [
    'medical',
    'Physician or Other Medical Assessment(s): (attach records if available in document tab)(account of what occurred)',
  ],
  [
    'otherExpert',
    'Other Professional or Expert Assessment(s): (attach records if available in document tab)',
  ],
  [
    'collateral',
    'Collateral Interviews (CPS interview w/referent, school personnel, child care provider, provider, family, relatives, friends, other individuals who witnessed the incident or to whom the victim states he/she disclosed the incident. All interviews must be documented in Contacts)',
  ],
  [
    'lawEnforcement',
    'Law Enforcement Involvement: (attach records if available in document tab)(account of what occurred)',
  ],
  ['criminalHistory', 'Relevant Criminal History (of any involved persons)'],
  [
    'homeCondition',
    'Condition of the Home: (ex., sleeping arrangements, sanitation, food supply, safety, etc.; attach records or pictures if available)',
  ],
];

export const FINDINGS_EXPLANATIONS: FormDefinition = {
  key: 'cps-ir.findings-explanations',
  version: 2,
  sections: [
    {
      key: 'explanations',
      label: 'Explanations',
      fields: EXPLANATIONS.map(([key, label]) => ({
        key,
        label,
        type: 'textarea' as const,
        maxLength: 8000,
      })),
    },
  ],
};

/** Which elements form a finding uses, by maltreatment type and finding (none: no form). */
export const FINDING_FORM: DecisionTable = {
  key: 'investigation.finding-form',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['type', 'finding'],
  outputs: ['form'],
  rules: [
    // Increment 153: CJAMS "NEGLECT INDICATED" pop-up (v1 @65m58s). Other types keep the generic form.
    {
      id: 'neglect-indicated',
      when: [{ eq: 'neglect' }, { eq: 'indicated' }],
      then: { form: 'cps-ir.finding-neglect-indicated' },
    },
    { id: 'indicated', when: [ANY, { eq: 'indicated' }], then: { form: 'cps-ir.finding-elements' } },
    {
      id: 'unsubstantiated',
      when: [ANY, { eq: 'unsubstantiated' }],
      then: { form: 'cps-ir.finding-elements' },
    },
    { id: 'none', when: [ANY, ANY], then: { form: '' } },
  ],
};

/** What a completion recommendation needs (CJAMS: "Recommend for transfer" continues in a service case). */
export const RECOMMENDATION_EFFECT: DecisionTable = {
  key: 'cps.recommendation-effect',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['recommendation'],
  outputs: ['requiresServiceCase'],
  rules: [
    { id: 'transfer', when: [{ eq: 'recommend-for-transfer' }], then: { requiresServiceCase: true } },
    { id: 'other', when: [ANY], then: { requiresServiceCase: false } },
  ],
};

/** Agency settings for completion: everyone on the case confirmed first (CJAMS checklist: yes). */
export const COMPLETION_SETTINGS: DecisionTable = {
  key: 'investigation.completion-settings',
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'persons-confirmed', when: [{ eq: 'persons-confirmed' }], then: { value: true } },
    // Increment 154 (CJAMS Review Checklist "Approved CANS-F", not mandatory, v1 @68m12s): the
    // templates shown on the checklist without being required (comma-separated); each is shown only
    // when the agency has enabled it in assessment.catalogue (CANS-F is licensed, off by default).
    { id: 'optional-assessments', when: [{ eq: 'optional-assessments' }], then: { value: 'cans-f' } },
  ],
};

/**
 * Increment 100 (CJAMS FD 01 "Overdue Reason"): when the face-to-face contact is late, a pop-up asks the
 * caseworker for the reason; it can be skipped this many times (CJAMS: 3).
 */
export const OVERDUE_PROMPT: DecisionTable = {
  key: 'investigation.overdue-prompt',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [{ id: 'max-skips', when: [{ eq: 'max-skips' }], then: { value: 3 } }],
};

export const CPS_COMPLETION_RULES = [
  FINDING_FORM,
  RECOMMENDATION_EFFECT,
  COMPLETION_SETTINGS,
  OVERDUE_PROMPT,
  COMPLETION_REQUIRED,
] as const;
export const CPS_COMPLETION_FORMS = [
  FINDING_ELEMENTS,
  FINDINGS_EXPLANATIONS,
  FINDING_NEGLECT_INDICATED,
] as const;

export const CPS_COMPLETION_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  {
    key: 'cps-recommendation',
    label: 'Disposition (recommendation at completion)',
    // Increment 153: the CJAMS Disposition list (v1 @68m42s). The earlier product values
    // (close-no-services, close-services-referred) are retired; stored values keep their key.
    values: [
      { key: 'recommend-for-closure', label: 'Recommend for closure' },
      { key: 'recommend-for-transfer', label: 'Recommend for Transfer' },
    ],
  },
  {
    key: 'finding-harm',
    label: 'Harm to the child',
    values: [
      { key: 'harm', label: 'Harm' },
      { key: 'substantial-risk', label: 'Substantial risk of harm' },
      { key: 'none', label: 'Neither' },
    ],
  },
  ...CPS_FINDINGS_CJAMS_CODE_TABLES,
];
