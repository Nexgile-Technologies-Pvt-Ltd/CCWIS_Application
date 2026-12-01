import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, SectionDefinition } from '@ccwis/engine-forms';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { SDM_GROUPS_CATALOGUE } from './cps-ir.sdm-catalogue.js';

/**
 * Increment 144 (video fidelity, CJAMS intake screening tab, CPS-IR training video 15m42s–19m58s):
 * the parts of the screening tool the video shows that the product did not have.
 *
 * - Section 1 lists the alleged victims and alleged maltreators (from Persons involved) on the tool
 *   itself, with remove (victims) and "Reset" (both), so items are marked without allegation rows.
 * - Overrides start at "No overrides apply"; the reasons open under the override chosen.
 * - Response time decision: "Immediate response required…" (criteria, mark all that apply) or
 *   "No immediate response criteria exist…" with the allegation response times ticked for the worker.
 * - Dangered influence: the under-1 corporal punishment question, the officer and the worker/supervisor.
 * - CPS response type: five mandatory criteria follow from section 1 and show greyed and ticked.
 *
 * Which answers tick which derived criterion is the decision table `cps-ir.sdm-derived` (rules are
 * data): an agency changes the rows, the form and the engine stay the same.
 */

const text = (key: string, label: string, maxLength = 100): FieldDefinition => ({
  key,
  label,
  type: 'text',
  maxLength,
});

/** Section 1: who the report is about (participant ids; the server checks the roles). */
export const SDM_PERSONS_SECTION: SectionDefinition = {
  key: 'alleged-persons',
  label: 'Alleged victims and maltreators',
  fields: [
    { key: 'allegedVictims', label: 'Alleged victim(s)', type: 'multiselect' },
    { key: 'allegedMaltreators', label: 'Alleged maltreator(s)', type: 'multiselect' },
  ],
};

/** Section 2: the override radio (CJAMS "Overrides"); the reason lists open under the choice. */
export const SDM_OVERRIDE_CHOICE_SECTION: SectionDefinition = {
  key: 'override-choice',
  label: 'Overrides',
  fields: [
    {
      key: 'overrideChoice',
      label: 'Override',
      type: 'radio',
      // Absent means none (answers saved before increment 144 have no choice).
      codeTable: 'sdm-override-choice',
    },
  ],
};

/** The allegation response times CJAMS ticks under "No immediate response criteria exist" (in its order). */
export const SDM_RESPONSE_TIME_ITEMS: readonly (readonly [key: string, label: string])[] = [
  ['rt-physical-abuse', 'Physical abuse-response within 24 hours'],
  ['rt-sexual-abuse', 'Sexual abuse-response within 24 hours'],
  ['rt-neglect', 'Neglect-response within 5 days'],
  ['rt-mental-injury', 'Mental injury-response within 5 days'],
  ['rt-screen-in-override', 'Screen-in Override'],
  ['rt-sen', 'There is Risk of Harm for a Substance Exposed Newborn. Response within 48 hours.'],
  ['rt-risk-of-harm', 'There is Risk of Harm. Response within 5 days.'],
];

/** Section 3 (CJAMS "Response time decision (complete for all screened in reports)"). */
export const SDM_RESPONSE_TIME_SECTION: SectionDefinition = {
  key: 'response-time-decision',
  label: 'Response time decision (complete for all screened in reports)',
  fields: [
    {
      key: 'responseTimeDecision',
      label: 'Response time decision',
      type: 'radio',
      codeTable: 'sdm-response-time-decision',
    },
    {
      // The CJAMS criteria list is not shown in the video: the product's immediate-criterion list (PO question).
      key: 'immediateCriteria',
      label: 'Immediate response criteria',
      type: 'multiselect',
      codeTable: 'immediate-criterion',
      required: true,
      visibleWhen: { field: 'responseTimeDecision', equals: 'immediate' },
    },
    ...SDM_RESPONSE_TIME_ITEMS.map(([key, label]): FieldDefinition => ({
      key,
      label,
      type: 'checkbox',
      visibleWhen: { field: 'responseTimeDecision', equals: 'no-immediate' },
    })),
  ],
};

/** CJAMS "Dangered influence" block (no field is marked required in the video). */
export const SDM_DANGERED_INFLUENCE_SECTION: SectionDefinition = {
  key: 'dangered-influence',
  label: 'Dangered influence',
  fields: [
    {
      key: 'infantCorporalPunishment',
      label:
        'Report includes allegation of abuse in which child is under 1 year old and has received corporal punishment.',
      type: 'radio',
      codeTable: 'yes-no',
    },
    text('officerFirstName', 'Officer First Name'),
    text('officerMiddleName', 'Officer Middle Name'),
    text('officerLastName', 'Officer Last Name'),
    text('officerBadgeNumber', 'Badge Number', 50),
    text('officerRecordNumber', 'Record Number', 50),
    text('dangerWorker', 'Worker'),
    text('dangerSupervisor', 'Supervisor'),
  ],
};

const itemsOf = (...groups: string[]): string[] =>
  SDM_GROUPS_CATALOGUE.filter((g) => groups.includes(g.key)).flatMap((g) => g.items.map(([k]) => k));

/**
 * Derived criteria: criterion (a checkbox of the form) ← the answers that tick it. A source is an
 * item key (checkbox) or `field=value` (a chosen option). The response-time rows follow the video
 * (neglect and risk of harm ticked for a neglect + risk-of-harm report); the mandatory-criteria
 * sources are the product's reading of the CJAMS labels (the video shows them unticked only).
 */
export const SDM_DERIVED_SOURCES: Readonly<Record<string, readonly string[]>> = {
  'md-sexual-abuse': itemsOf('sexual-abuse'),
  'md-out-of-home': [
    'providerSetting=foster-home',
    'providerSetting=group-home',
    'providerSetting=child-placement-agency',
  ],
  'md-death-serious-injury': ['pa-suspicious-death', 'gn-suspicious-death', 'childFatality=yes'],
  'md-mental-injury': itemsOf('mental-injury'),
  'md-failure-to-thrive': ['gn-failure-to-thrive'],
  'rt-physical-abuse': itemsOf('physical-abuse'),
  'rt-sexual-abuse': itemsOf('sexual-abuse'),
  'rt-neglect': itemsOf(
    'general-neglect',
    'failure-to-protect',
    'abandonment',
    'unattended-child',
    'medical-neglect',
  ),
  'rt-mental-injury': itemsOf('mental-injury'),
  'rt-screen-in-override': ['overrideChoice=screen-in'],
  'rt-sen': ['roh-sen'],
  'rt-risk-of-harm': itemsOf('risk-of-harm').filter((k) => k !== 'roh-sen'),
  // Increment 173 (CJAMS SEN document; suite Risk of Harm r15): ticked and read-only when an Active
  // substance-exposed newborn is on the intake (the fact `person.active-sen`, from the person's flag).
  'roh-sen': ['person.active-sen'],
};

export const SDM_DERIVED: DecisionTable = {
  key: 'cps-ir.sdm-derived',
  // v2 (increment 173): Substance Exposed Newborn from an Active SEN child on the intake.
  version: 2,
  hitPolicy: 'COLLECT',
  inputs: ['source'],
  outputs: ['criterion'],
  rules: Object.entries(SDM_DERIVED_SOURCES).flatMap(([criterion, sources]) =>
    sources.map((source) => ({ id: `${criterion}:${source}`, when: [{ eq: source }], then: { criterion } })),
  ),
};

export const SDM_SECTION_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'sdm-override-choice',
    label: 'Screening tool override',
    values: [
      { key: 'none', label: 'No overrides apply' },
      {
        key: 'screen-out',
        label:
          'Screen out: One or more maltreatment types are marked, but referral will be screened out (mark all that apply)',
      },
      {
        key: 'screen-in',
        label:
          'Screen in: No maltreatment type is marked, but referral will be opened and assigned for child protective services (CPS) investigation (mark all that apply)',
      },
    ],
  },
  {
    key: 'sdm-response-time-decision',
    label: 'Response time decision',
    values: [
      {
        key: 'immediate',
        label: 'Immediate response required based on one or more criteria below (mark all that apply):',
      },
      {
        key: 'no-immediate',
        label: 'No immediate response criteria exist and allegations include the following:',
      },
    ],
  },
];
