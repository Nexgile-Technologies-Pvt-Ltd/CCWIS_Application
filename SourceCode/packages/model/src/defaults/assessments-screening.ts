import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { APPROVAL_FIELDS, prefilled } from './assessments-common.js';

/**
 * Increment 206 (instrument batch 1, screening; docs/briefs/instruments/206.md, gap rows B-1, B-14,
 * B-15): the Caregiver Substance Use Screening (here), the Youth Trafficking Indicators Screen and
 * the Transition to Adulthood Exit Survey (assessments-screening-youth.ts). The wording, options and
 * rules are the reference videos' (owner decision Q5: the Demo County default); an agency replaces
 * them through configuration (the forms, their code tables and decision tables are data).
 */

/** A code table default (local shape: importing cps-ir.code-tables would make an import cycle). */
export type CodeTableDefault = {
  readonly key: string;
  readonly label: string;
  readonly values: readonly { readonly key: string; readonly label: string }[];
};

/** A required Yes / No question (code table `yes-no`). */
export const yesNo = (key: string, label: string, required = true): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  ...(required ? { required: true } : {}),
});

/** Text shown on the form (a heading or a paragraph); no answer. */
export const say = (key: string, label: string, text?: string): FieldDefinition => ({
  key,
  label,
  type: 'guidance',
  ...(text ? { text } : {}),
});

/** Comments shown when the question is answered Yes. */
const yesComment = (item: string): FieldDefinition => ({
  key: `${item}Comment`,
  label: 'Comments',
  type: 'textarea',
  maxLength: 2000,
  visibleWhen: { field: item, equals: 'yes' },
});

/** "Choose a date", shown when the question is answered Yes (items 7 and 8). */
const yesDate = (item: string): FieldDefinition => ({
  key: `${item}Date`,
  label: 'Choose a date',
  type: 'date',
  visibleWhen: { field: item, equals: 'yes' },
});

/** Part I, items 1–13, in the reference wording; `true` marks the items with a date. */
const PART_ONE: readonly (readonly [string, boolean?])[] = [
  ['Client appeared to be under the influence of drugs and/or alcohol.'],
  ['Client showed physical symptoms of trembling, sweating, stomach cramps, nervousness.'],
  ['Drug paraphernalia was present in the home, i.e. pipes, charred spoons, foils, blunts, etc.'],
  [
    'Evidence of alcohol abuse was present in the home, i.e., excessive number of visible bottles/cans whether empty or not.',
  ],
  ['There was a report of a positive drug screen at birth for mother, child. List drugs detected.'],
  ['There was an Allegation of Substance Abuse in the CPS Report'],
  ['The child(ren) reports substance abuse in the home. When?', true],
  ['The client has been in substance abuse treatment. When?', true],
  [
    'The client has used the following in the last twelve months: marijuana/hashish, heroin/opiates, cocaine/crack, other drugs.',
  ],
  [
    'Client shared that he/she has experienced negative consequences from the misuse of alcohol, i.e. DWI/DUI; domestic violence; drug possession charge; other.',
  ],
  [
    'Client shared he/she experienced trouble with the law due to the use of alcohol or other drugs: DWI/DUI; domestic violence; drug possession charge; other',
  ],
  [
    "There are adults who may be using drugs and/or misusing alcohol who have regular contact with the client's child(ren).",
  ],
  ['The client acknowledges medical complications due to the use of substances.'],
];

/** The item keys q1 … q13. */
export const PADS_ITEMS = PART_ONE.map((_, i) => `q${i + 1}`);
/** Items 1–12: any Yes recommends a referral. */
export const PADS_REFERRAL_ITEMS = PADS_ITEMS.slice(0, 12);

const partOneFields = (): FieldDefinition[] =>
  PART_ONE.flatMap(([label, dated], i) => {
    const key = `q${i + 1}`;
    return [
      { ...yesNo(key, `${i + 1}. ${label}`), requiredMessage: `Please answer question ${i + 1}` },
      ...(dated ? [yesDate(key)] : []),
      yesComment(key),
    ];
  });

/** Part III "check all that apply"; a box with a follow-up shows it when ticked. */
const PART_THREE: readonly (readonly [string, string, FieldDefinition?])[] = [
  ['ftaScreening', 'Failed to appear for AOD screening'],
  ['ftsRelease', 'Failed to sign release-of-information consent form'],
  ['refusedAssessment', 'Refused AOD assessment'],
  ['negativeScreen', 'Negative AOD screen'],
  ['positiveScreen', 'Positive AOD screen'],
  ['acknowledges', 'Client acknowledges substance abuse'],
  ['referredTreatment', 'Referred for AOD assessment/treatment'],
  [
    'ftaAssessment',
    'Failed to appear AOD assessment on',
    { key: 'ftaAssessmentDate', label: 'Date of the missed AOD assessment', type: 'date' },
  ],
  [
    'inTreatment',
    'Currently in AOD Treatment at',
    { key: 'inTreatmentAt', label: 'Where the client is in AOD treatment', type: 'text', maxLength: 200 },
  ],
];

const partThreeFields = (): FieldDefinition[] =>
  PART_THREE.flatMap(([key, label, follow]) => [
    { key, label, type: 'checkbox' } as FieldDefinition,
    ...(follow ? [{ ...follow, visibleWhen: { field: key, equals: true } }] : []),
  ]);

/**
 * The "referral recommended" hint (a hint, never a block): a Yes on any of items 1–12, or an
 * observation in item 13 (a Yes on item 13, or the other observations recorded), recommends a
 * referral for an Alcohol and Other Drug assessment. Rules are data: an agency changes the table.
 */
export const PADS_REFERRAL: DecisionTable = {
  key: 'assessment.pads-referral',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['anyYes', 'item13', 'observations'],
  outputs: ['referral'],
  rules: [
    { id: 'any-yes', when: [{ eq: true }, { any: true }, { any: true }], then: { referral: 'recommended' } },
    { id: 'item-13', when: [{ any: true }, { eq: true }, { any: true }], then: { referral: 'recommended' } },
    {
      id: 'observations',
      when: [{ any: true }, { any: true }, { eq: true }],
      then: { referral: 'recommended' },
    },
    { id: 'none', when: [{ any: true }, { any: true }, { any: true }], then: { referral: 'not-required' } },
  ],
};

/**
 * Owner decision Q2 (2026-11-04): the offices where the Caregiver Substance Use Screening is
 * required on a CPS case — a configuration list an administrator edits (Administration,
 * Configuration changes, rule `assessment.substance-screen-offices`). One row per office: `office`
 * is the organisation unit's id (the case's unit or any unit above it matches) and `template` the
 * assessment required there (`pads`). EMPTY by default: no office requires it until the agency adds
 * its offices (the dev seed adds Demo County's).
 */
export const SUBSTANCE_SCREEN_OFFICES: DecisionTable = {
  key: 'assessment.substance-screen-offices',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['office'],
  outputs: ['template'],
  rules: [],
};

/**
 * B-1 Caregiver Substance Use Screening (reference "PADS" form), version 2 of `casework.pads`: the
 * key is kept, so the catalogue's `pads` template, the Plan of Safe Care check (approved screening,
 * `casework.safe-care-settings` `pads-template`) and the plan's own v1 screening keep working.
 * Identifying information, the clients (per client: DOB, address and contact pre-filled), Part I
 * (13 required Yes/No items, comments and dates on Yes, the referral hint from a rule), Part II
 * (referral), Part III (the treatment provider's section) and the Authorization step.
 */
export const PADS: FormDefinition = {
  key: 'casework.pads',
  version: 2,
  stepper: true,
  facts: {
    anyYes: { anyOf: PADS_REFERRAL_ITEMS, equals: 'yes' },
    item13: { anyOf: ['q13'], equals: 'yes' },
    observations: { filled: 'otherComments' },
  },
  sections: [
    {
      key: 'identifying',
      label: 'Identifying Information',
      icon: 'identification',
      fields: [
        prefilled('caseWorker', 'Case Worker', 'worker.name'),
        { key: 'workerPhone', label: 'Worker Telephone Number', type: 'phone', prefill: 'worker.phone' },
        prefilled('supervisor', 'Supervisor', 'supervisor.name'),
        { key: 'supervisorPhone', label: 'Supervisor Telephone', type: 'phone', prefill: 'supervisor.phone' },
      ],
    },
    {
      key: 'clients',
      label: 'Preliminary Alcohol and Other Drugs Screening',
      icon: 'people',
      required: true,
      repeat: { persons: 'case.persons', personLabel: 'Client', addLabel: 'Add client' },
      fields: [
        { key: 'dob', label: 'D.O.B', type: 'date', fillFrom: { column: 'person', attribute: 'dob' } },
        {
          key: 'address',
          label: 'Address',
          type: 'text',
          maxLength: 300,
          fillFrom: { column: 'person', attribute: 'address', editable: true },
        },
        {
          key: 'contact',
          label: 'Contact',
          type: 'phone',
          fillFrom: { column: 'person', attribute: 'phone', editable: true },
        },
      ],
    },
    {
      key: 'partOne',
      label: 'Part I: Assessment',
      icon: 'assessment',
      fields: [
        say(
          'partOneInstruction',
          'Instructions',
          'Please answer each question with either a "YES" or "No." If there is a "YES" checked for questions 1-12, a referral can be made for the child welfare client to an Substance Abuse Treatment Provider for a comprehensive alcohol and other drug assessment.',
        ),
        ...partOneFields(),
        {
          key: 'otherComments',
          label: 'Other Comments (Record observations not listed above)',
          type: 'textarea',
          maxLength: 4000,
        },
        {
          key: 'referralHint',
          label: 'Referral',
          type: 'decision',
          codeTable: 'pads-referral',
          decision: { table: PADS_REFERRAL.key, output: 'referral', manual: [] },
        },
      ],
    },
    {
      key: 'partTwo',
      label: 'Part II: Referral',
      icon: 'directions',
      fields: [
        say(
          'partTwoStop',
          '1.',
          'If you have checked all boxes with a "NO" and have not recorded any observations in item 13. STOP. An Alcohol and Other Drug referral is not required. This form must be filed in the client\'s case record.',
        ),
        say(
          'partTwoRefer',
          '2.',
          'If you have checked at least one box with a "YES" or have recorded observations in item 13, please refer the client for an Alcohol and Other Drug Assessment',
        ),
        yesNo('consent', '3. Does the client consent to a referral?', false),
        {
          key: 'dateReferred',
          label: 'Date client referred',
          type: 'date',
          visibleWhen: { field: 'consent', equals: 'yes' },
        },
        prefilled('caseworkerName', 'Caseworker Name', 'user.name'),
        { key: 'caseworkerDate', label: 'Date', type: 'date' },
      ],
    },
    {
      key: 'partThree',
      label: 'Part III: Substance Abuse Treatment Provider',
      icon: 'local_hospital',
      fields: [
        say(
          'partThreeNote',
          'Substance Abuse Treatment Provider',
          'Substance Abuse Treatment Provider to complete this section and return copy to the Caseworker.',
        ),
        say('partThreeCheck', '1. Check all that apply:'),
        ...partThreeFields(),
        say('providerHeading', '2. SUBSTANCE ABUSE TREATMENT PROVIDER'),
        { key: 'providerName', label: 'Name', type: 'text', maxLength: 200 },
        { key: 'providerPhone', label: 'Telephone Number', type: 'phone' },
        { key: 'providerEmail', label: 'Email Address', type: 'text', maxLength: 200 },
        {
          key: 'providerSignature',
          label: 'Substance Abuse Treatment Provider Signature',
          type: 'signature',
        },
        { key: 'providerDate', label: 'Date', type: 'date' },
        { key: 'providerComments', label: '3. COMMENTS', type: 'textarea', maxLength: 4000 },
      ],
    },
    {
      key: 'approval',
      label: 'Authorization',
      icon: 'verified_user',
      approval: true,
      fields: APPROVAL_FIELDS,
    },
  ],
};

export const SCREENING_PADS_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'pads-referral',
    label: 'Caregiver substance use screening referral',
    values: [
      {
        key: 'recommended',
        label: 'Referral recommended: refer the client for an Alcohol and Other Drug Assessment',
      },
      { key: 'not-required', label: 'An Alcohol and Other Drug referral is not required' },
    ],
  },
];
