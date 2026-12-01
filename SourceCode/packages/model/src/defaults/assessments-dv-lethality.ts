import type { Condition, DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { APPROVAL_FIELDS, initiatedNow, prefilled } from './assessments-common.js';

/**
 * Increment 212 (docs/briefs/instruments/212a.md): the Domestic Violence Lethality Screen, in the
 * reference video's wording (product owner Q5: no licence pack; the state banner, officials and the
 * grant paragraph are dropped). Scoring is data: a Yes on any of questions 1–3, or 4 or more Yes on
 * questions 4–11, is High-Danger based on score (points and level tables); "Check one" is the
 * decision field, pre-selected from the score, and the screener may choose "first responder
 * belief" instead. The older lethality screen stays read-only legacy.
 */

const yesNo = (key: string, label: string, required = true): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  required,
});
const check = (key: string, label: string): FieldDefinition => ({ key, label, type: 'checkbox' });

/** The 11 items (answered Yes / No / Not Answered/Unknown). */
export const LETHALITY_ITEMS: readonly [string, string][] = [
  ['q1', '1. Have they ever used a weapon against you or threatened you with a weapon?'],
  ['q2', '2. Do you think they might try to kill you?'],
  ['q3', '3. Have they ever tried to choke/strangle you (cut off breathing)?'],
  ['q4', '4. Have they threatened to kill you or your children?'],
  ['q5', '5. Do they have a gun, or can they easily get one?'],
  ['q6', '6. Are they violently or constantly jealous or do they control most of your daily activities?'],
  ['q7', '7. Have you left them or separated after living together or being married?'],
  ['q8', '8. Are they unemployed?'],
  ['q9', '9. Have they ever tried to kill themselves?'],
  ['q10', '10. Do you have a child/children that they know are not theirs?'],
  ['q11', '11. Do they follow or spy on you or leave threatening messages?'],
];
/** The screen was given: neither "victim declined" nor "could not administer" is ticked. */
const SCREEN_GIVEN = {
  all: [
    { field: 'declined', equals: false },
    { field: 'notAdministered', equals: false },
  ],
} as const;
const item = ([key, label]: [string, string]): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'dv-lethality-answer',
  // Demo validation, video 9 (B-8): a victim who declined, or a screen the worker could not
  // administer, has no answers to give; otherwise every item is required.
  requiredWhen: SCREEN_GIVEN,
});

const HEADER: readonly FieldDefinition[] = [
  {
    key: 'title',
    label: 'Domestic Violence Lethality Screen for Child Welfare and Adult Services Workers and Screeners',
    type: 'guidance',
  },
  {
    key: 'client',
    label: "Client's name",
    type: 'grid',
    addLabel: "Add client's name",
    minRows: 1,
    requiredMessage: "Please select Client's name",
    columns: [
      { key: 'person', label: "Client's name", type: 'select', optionsFrom: 'case.persons', required: true },
      { key: 'dob', label: 'DOB', type: 'text', fillFrom: { column: 'person', attribute: 'dob' } },
      { key: 'gender', label: 'Gender', type: 'text', fillFrom: { column: 'person', attribute: 'gender' } },
      {
        key: 'race',
        label: 'Race/Ethnicity',
        type: 'text',
        fillFrom: { column: 'person', attribute: 'race' },
      },
    ],
  },
  initiatedNow('screenedAt', 'Date and Time'),
  prefilled('screenerName', 'Screener Name', 'user.name'),
  { key: 'screenerEmail', label: 'Screener Email', type: 'text', maxLength: 200, prefill: 'user.email' },
  prefilled('office', 'Local agency/office', 'case.ldss'),
  prefilled('caseNumber', 'Case #', 'case.number'),
  { key: 'clientPhone', label: "Client's Phone", type: 'phone', sensitivity: 'pii' },
  yesNo('safePhone', 'Is this a safe #?', false),
  {
    key: 'relationship',
    label: 'Relationship to offender',
    type: 'select',
    codeTable: 'dv-relationship-to-offender',
    required: true,
    requiredMessage: 'Please select Relationship to offender',
  },
  yesNo('consentFollowUp', 'Consent to follow-up call from service provider'),
  check('declined', 'Check here if victim declined to be screened'),
  check('advised', 'Advised victim of duty to report of the screen'),
  check('notAdministered', 'Check here if the worker could not administer the screen'),
];

const ITEMS: readonly FieldDefinition[] = [
  {
    key: 'automaticBanner',
    label: 'A "Yes" response to any of Questions #1-3 is an automatic High-Danger Assessment',
    type: 'guidance',
  },
  ...LETHALITY_ITEMS.slice(0, 3).map(item),
  {
    key: 'countBanner',
    label: '"Yes" responses to at least four of Questions #4-11 is an automatic High-Danger Assessment',
    type: 'guidance',
  },
  ...LETHALITY_ITEMS.slice(3).map(item),
  {
    key: 'otherWorries',
    label: 'Is there anything else that worries you about your safety? (If "yes") What worries you?',
    type: 'textarea',
    maxLength: 4000,
  },
];

const DISCLAIMER =
  'However, each situation may present unique factors that influence risk for lethal violence that are ' +
  'not captured by this screen. Although most victims who are assessed as "High-Danger" would not be ' +
  'expected to be killed, these victims face much higher risk than that of other victims of intimate ' +
  'partner violence. All domestic violence is serious. This Screen should not be used to determine ' +
  'whether someone is a victim or is at risk of re-assault.';
const CONSENT = 'consentProgram';
const UPLOADED = 'signedUploaded';

const ASSESSMENT: readonly FieldDefinition[] = [
  {
    key: 'responderText',
    label: 'First responder',
    type: 'guidance',
    text:
      'A first responder may make a High-Danger Assessment if the first responder believes the victim ' +
      'is in a potentially lethal (imminent danger of IPH) situation.',
  },
  {
    key: 'checkOne',
    label: 'Check one:',
    type: 'decision',
    codeTable: 'dv-lethality-result',
    decision: { table: 'assessment.dv-lethality-result', output: 'result', manual: ['high-danger-belief'] },
  },
  yesNo(
    'hotlineCalled',
    'If the victim is High-Danger, did the first responder make a call to the hotline?',
    false,
  ),
  {
    ...yesNo('advocateSpoken', 'Did the victim speak with the hotline advocate?'),
    visibleWhen: { field: 'hotlineCalled', equals: 'yes' },
  },
  { key: 'disclaimer', label: 'Please note:', type: 'guidance', text: DISCLAIMER },
  {
    key: 'consentText',
    label: 'Consent',
    type: 'guidance',
    text:
      'Did client consent to the screen being given to the local domestic violence service program for ' +
      'statistical and follow-up purposes.',
  },
  check(
    CONSENT,
    'I consent to this screen being given to the local domestic violence service program for statistical and follow-up purposes.',
  ),
  {
    key: 'clientSignature',
    label: 'Client Signature',
    type: 'signature',
    visibleWhen: { field: CONSENT, equals: true },
    requiredWhen: {
      all: [
        { field: CONSENT, equals: true },
        { field: UPLOADED, equals: false },
      ],
    },
    requiredMessage: 'Please sign, or tick client signed document uploaded',
  },
  { ...check(UPLOADED, 'client signed document uploaded'), visibleWhen: { field: CONSENT, equals: true } },
];

/** The sign-off: the person completing the report signs (required); the footer is configurable text. */
const SIGN_OFF: readonly FieldDefinition[] = [
  ...APPROVAL_FIELDS.map((f) =>
    f.key === 'caseworkerSignature'
      ? { ...f, label: 'Signature Person completing the report', required: true }
      : f,
  ),
  {
    key: 'hotline',
    label: 'National Domestic Violence Hotline',
    type: 'guidance',
    text: '1-800-799-SAFE (7233), Text "START" to 88788',
  },
];

export const DV_LETHALITY: FormDefinition = {
  key: 'dv.lethality-screen',
  version: 2,
  stepper: true,
  scoring: {
    points: 'assessment.dv-lethality-points',
    columns: [
      { key: 'automatic', label: 'Yes on questions 1–3' },
      { key: 'count', label: 'Yes on questions 4–11' },
    ],
    items: LETHALITY_ITEMS.map(([key]) => ({ key, fields: [key] })),
    level: 'assessment.dv-lethality-level',
    fact: 'lethality',
  },
  sections: [
    { key: 'client', label: 'Client', icon: 'identification', fields: HEADER },
    { key: 'screen', label: 'Screen', icon: 'warning', fields: ITEMS },
    { key: 'assessment', label: 'Assessment', icon: 'report', fields: ASSESSMENT },
    { key: 'approval', label: 'Sign-off', icon: 'verified_user', approval: true, fields: SIGN_OFF },
  ],
};

const ANY: Condition = { any: true };

/** A Yes on 1–3 counts as automatic; a Yes on 4–11 counts towards the four. */
export const DV_LETHALITY_POINTS: DecisionTable = {
  key: 'assessment.dv-lethality-points',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['item', 'answer'],
  outputs: ['automatic', 'count'],
  rules: [
    ...LETHALITY_ITEMS.map(([key], i) => ({
      id: `${key}-yes`,
      when: [{ eq: key }, { eq: 'yes' }],
      then: i < 3 ? { automatic: 1, count: 0 } : { automatic: 0, count: 1 },
    })),
    { id: 'other', when: [ANY, ANY], then: { automatic: 0, count: 0 } },
  ],
};

/** High-Danger based on score: any automatic Yes, or 4 or more Yes on questions 4–11. */
export const DV_LETHALITY_LEVEL: DecisionTable = {
  key: 'assessment.dv-lethality-level',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['automatic', 'count'],
  outputs: ['level'],
  rules: [
    { id: 'automatic', when: [{ gte: 1 }, ANY], then: { level: 'high-danger' } },
    { id: 'four-or-more', when: [ANY, { gte: 4 }], then: { level: 'high-danger' } },
    { id: 'not', when: [ANY, ANY], then: { level: 'not-high-danger' } },
  ],
};

/** "Check one" pre-selected from the scored level (the screener may choose first responder belief). */
export const DV_LETHALITY_RESULT: DecisionTable = {
  key: 'assessment.dv-lethality-result',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['lethality'],
  outputs: ['result'],
  rules: [
    { id: 'score', when: [{ eq: 'high-danger' }], then: { result: 'high-danger-score' } },
    { id: 'not', when: [ANY], then: { result: 'not-high-danger' } },
  ],
};

const list = (key: string, label: string, values: [string, string][]) => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

export const DV_LETHALITY_CODE_TABLES = [
  list('dv-lethality-answer', 'Lethality screen answer', [
    ['yes', 'Yes'],
    ['no', 'No'],
    ['unknown', 'Not Answered/Unknown'],
  ]),
  list('dv-lethality-result', 'Lethality screen result', [
    ['high-danger-score', 'Victim is High-Danger based on score'],
    ['high-danger-belief', 'Victim is High-Danger based on first responder belief'],
    ['not-high-danger', 'Victim is not assessed as High-Danger'],
  ]),
  // The video's code list is not opened: seeded values for the agency to configure.
  list('dv-relationship-to-offender', 'Relationship to offender', [
    ['spouse', 'Spouse'],
    ['former-spouse', 'Former spouse'],
    ['intimate-partner', 'Intimate partner'],
    ['former-intimate-partner', 'Former intimate partner'],
    ['dating', 'Dating partner'],
    ['co-parent', 'Parent of a child in common'],
    ['family-member', 'Family member'],
    ['other', 'Other'],
  ]),
] as const;
