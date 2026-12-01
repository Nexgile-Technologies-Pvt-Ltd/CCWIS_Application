import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition, SectionDefinition } from '@ccwis/engine-forms';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import {
  SDM_GROUPS_CATALOGUE,
  SDM_OVERRIDES,
  SDM_RESPONSE_TYPE,
  type SdmChecklist,
} from './cps-ir.sdm-catalogue.js';
import {
  SDM_DANGERED_INFLUENCE_SECTION,
  SDM_DERIVED,
  SDM_OVERRIDE_CHOICE_SECTION,
  SDM_PERSONS_SECTION,
  SDM_RESPONSE_TIME_SECTION,
  SDM_RESPONSE_TIME_ITEMS,
  SDM_SECTION_CODE_TABLES,
} from './cps-ir.sdm-sections.js';

/**
 * Screening tool questions at intake (increment 85; CJAMS FD 01 "SDM" tab: Maltreatment
 * Type, Recommendations and Override, CPS Response Type; prototype v3.0 `intake-sdm`).
 *
 * The catalogue (cps-ir.sdm-catalogue.ts, increment 86) is CJAMS's, shipped as an editable product default.
 * The SDM instrument content is licensed; an agency loads its licensed version by changing this form
 * and the item table (CONFIGURABLE), the engine stays the same (CORE).
 */

const GROUPS = SDM_GROUPS_CATALOGUE;
const CHECKLISTS = [...SDM_OVERRIDES, ...SDM_RESPONSE_TYPE];
/** Increment 144: an override's reasons open under its choice (CJAMS "Overrides" radio). */
const CHOICE: Readonly<Record<string, string>> = {
  'screen-out-override': 'screen-out',
  'screen-in-override': 'screen-in',
};

const check = (key: string, label: string): FieldDefinition => ({ key, label, type: 'checkbox' });
const specify = (key: string, label: string, when: string): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  required: true,
  maxLength: 2000,
  visibleWhen: { field: when, equals: true },
});

/** An override or CPS response type checklist as a section (overrides open under their choice). */
function checklistSection(o: SdmChecklist): SectionDefinition {
  const choice = CHOICE[o.key];
  const when = choice ? { visibleWhen: { field: 'overrideChoice', equals: choice } } : {};
  const fields: FieldDefinition[] = o.codeTable
    ? [
        { key: o.key, label: 'Reasons', type: 'multiselect', codeTable: o.codeTable, ...when },
        {
          key: `${o.key}-other`,
          label: 'Specify the reason',
          type: 'textarea',
          required: true,
          maxLength: 2000,
          visibleWhen: { field: o.key, includes: 'other' },
        },
      ]
    : [
        ...o.items.map(([k, l]) => ({ ...check(k, l), ...when })),
        ...(o.specify ? [specify(`${o.specify}-text`, 'Specify the reason', o.specify)] : []),
      ];
  return { key: o.key, label: o.label, fields };
}

export const SDM_SCREENING: FormDefinition = {
  key: 'cps-ir.sdm-screening',
  // v2 (increment 86): the CJAMS catalogue, duplicate-report screen-out, CPS response type sections;
  // v3 (increment 97): screen-in override reasons from the screen-in-override-reason code table.
  // v4 (increment 144, video fidelity): alleged victims and maltreators, the override choice, the
  // response time decision, Dangered influence and the derived CPS response type criteria, in the
  // CJAMS order.
  version: 4,
  sections: [
    SDM_PERSONS_SECTION,
    {
      key: 'indicators',
      label: 'Mandatory questions',
      fields: [
        {
          key: 'providerInvolved',
          label: 'Provider-involved maltreatment',
          type: 'radio',
          codeTable: 'yes-no',
          required: true,
        },
        {
          key: 'providerSetting',
          label: 'Placement setting',
          type: 'select',
          codeTable: 'provider-setting',
          required: true,
          visibleWhen: { field: 'providerInvolved', equals: 'yes' },
        },
        {
          key: 'providerName',
          label: 'Provider name',
          type: 'text',
          maxLength: 200,
          visibleWhen: { field: 'providerInvolved', equals: 'yes' },
        },
        {
          key: 'childFatality',
          label: 'Child fatality or near fatality',
          type: 'radio',
          codeTable: 'yes-no',
          required: true,
        },
        {
          key: 'traffickingConcern',
          label: 'Concern for trafficking',
          type: 'radio',
          codeTable: 'yes-no',
          required: true,
        },
        {
          key: 'traffickingType',
          label: 'Trafficking type',
          type: 'select',
          codeTable: 'trafficking-type',
          required: true,
          visibleWhen: { field: 'traffickingConcern', equals: 'yes' },
        },
      ],
    },
    ...GROUPS.map((g) => ({ key: g.key, label: g.label, fields: g.items.map(([k, l]) => check(k, l)) })),
    SDM_OVERRIDE_CHOICE_SECTION,
    ...SDM_OVERRIDES.map(checklistSection),
    SDM_RESPONSE_TIME_SECTION,
    SDM_DANGERED_INFLUENCE_SECTION,
    ...SDM_RESPONSE_TYPE.map(checklistSection),
    {
      key: 'worker',
      label: 'Your recommendation',
      fields: [
        {
          key: 'workerRequest',
          label: 'Your recommendation to the supervisor',
          type: 'radio',
          codeTable: 'sdm-worker-request',
          required: true,
        },
        { key: 'workerRequestReason', label: 'Reason for your request', type: 'textarea', maxLength: 2000 },
      ],
    },
  ],
};

/**
 * What each marked SDM item means for screening: effect (ir, ar, roh, sen, or an override), its rank
 * (the highest-ranked effect wins: SEN, then IR, AR and risk of harm) and its response time in hours.
 * Select answers are keyed `field=value` (sex trafficking forces IR; the reference was inconsistent
 * about labour trafficking, so it defaults to AR with a 24-hour response).
 */
export const SDM_ITEM_EFFECT: DecisionTable = {
  key: 'cps-ir.sdm-item',
  // v2 (increment 86): CJAMS items, CPS response type criteria (IR, no change to the response time),
  // out-of-home placement settings (a mandatory IR criterion) and SEN within 48 hours; v3 (increment
  // 97) the screen-in override as one reason list (any reason chosen), keeping the earlier item keys;
  // v4 (increment 144) the override choice and the Dangered influence under-1 corporal punishment answer.
  version: 4,
  hitPolicy: 'FIRST',
  inputs: ['item'],
  outputs: ['effect', 'rank', 'hours'],
  rules: [
    ...GROUPS.flatMap((g) =>
      g.items.map(([key, , effect, hours]) => ({
        id: key,
        when: [{ eq: key }],
        then: { effect, rank: { sen: 4, ir: 3, ar: 2, roh: 1 }[effect] ?? 0, hours },
      })),
    ),
    ...CHECKLISTS.flatMap((o) =>
      (o.codeTable ? [[o.key] as const] : o.items).map(([key]) => ({
        id: key,
        when: [{ eq: key }],
        then: { effect: o.effect, rank: 0, hours: 999 },
      })),
    ),
    // Increment 144: the response-time ticks show what the items mean; they change nothing themselves.
    ...SDM_RESPONSE_TIME_ITEMS.map(([key]) => ({
      id: key,
      when: [{ eq: key }],
      then: { effect: 'none', rank: 0, hours: 999 },
    })),
    // Answers saved before increment 97 keep their meaning.
    ...['si-court-order', 'si-other'].map((key) => ({
      id: key,
      when: [{ eq: key }],
      then: { effect: 'screen-in-override', rank: 0, hours: 999 },
    })),
    // Abuse or neglect in an out-of-home placement is a mandatory IR criterion (CJAMS CPS response type).
    ...['foster-home', 'group-home', 'child-placement-agency'].map((setting) => ({
      id: `out-of-home-${setting}`,
      when: [{ eq: `providerSetting=${setting}` }],
      then: { effect: 'pathway-ir', rank: 0, hours: 999 },
    })),
    // Increment 144 (CJAMS Overrides radio): the choice itself is the override, reasons or not.
    {
      id: 'override-screen-out',
      when: [{ eq: 'overrideChoice=screen-out' }],
      then: { effect: 'screen-out-override', rank: 0, hours: 999 },
    },
    {
      id: 'override-screen-in',
      when: [{ eq: 'overrideChoice=screen-in' }],
      then: { effect: 'screen-in-override', rank: 0, hours: 999 },
    },
    // Increment 144 (CJAMS Dangered influence): the video shows only the answer No, so what Yes changes
    // is a product default (PO question): an investigation within 24 hours, as for any child under 1.
    {
      id: 'infant-corporal-punishment',
      when: [{ eq: 'infantCorporalPunishment=yes' }],
      then: { effect: 'ir', rank: 3, hours: 24 },
    },
    {
      id: 'sex-trafficking',
      when: [{ eq: 'traffickingType=sex' }],
      then: { effect: 'ir', rank: 3, hours: 24 },
    },
    {
      id: 'labor-trafficking',
      when: [{ eq: 'traffickingType=labor' }],
      then: { effect: 'ar', rank: 2, hours: 24 },
    },
    { id: 'other', when: [{ any: true }], then: { effect: 'none', rank: 0, hours: 999 } },
  ],
};

/** Which SDM groups open for an allegation type (the prototype opens them from the allegations). */
export const SDM_GROUPS: DecisionTable = {
  key: 'cps-ir.sdm-groups',
  version: 2,
  hitPolicy: 'COLLECT',
  inputs: ['type'],
  outputs: ['group'],
  rules: GROUPS.flatMap((g) =>
    g.types.map((t) => ({ id: `${g.key}-${t}`, when: [{ eq: t }], then: { group: g.key } })),
  ),
};

/** Agency settings: whether SDM must be completed before a CPS report is submitted (CJAMS: yes). */
export const SDM_SETTINGS: DecisionTable = {
  key: 'intake.sdm-settings',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [{ id: 'required', when: [{ eq: 'required' }], then: { value: true } }],
};

export const SDM_RULES = [SDM_ITEM_EFFECT, SDM_GROUPS, SDM_SETTINGS, SDM_DERIVED] as const;
export const SDM_FORMS = [SDM_SCREENING] as const;

export const SDM_CODE_TABLES: readonly CodeTableDefault[] = [
  ...SDM_SECTION_CODE_TABLES,
  {
    key: 'yes-no',
    label: 'Yes or no',
    values: [
      { key: 'yes', label: 'Yes' },
      { key: 'no', label: 'No' },
    ],
  },
  {
    key: 'provider-setting',
    label: 'Placement setting (provider-involved maltreatment)',
    values: [
      { key: 'foster-home', label: 'Foster (resource) home' },
      { key: 'group-home', label: 'Group home' },
      { key: 'child-placement-agency', label: 'Child placement agency (CPA)' },
      { key: 'school', label: 'School' },
      { key: 'licensed-daycare', label: 'Licensed daycare' },
      { key: 'private-placement', label: 'Private placement' },
    ],
  },
  {
    key: 'trafficking-type',
    label: 'Trafficking type',
    values: [
      { key: 'sex', label: 'Sex trafficking' },
      { key: 'labor', label: 'Labor trafficking' },
    ],
  },
  {
    // Increment 97: CJAMS gives no screen-in override reasons; these are product defaults an agency
    // replaces. "Other" asks for the reason.
    key: 'screen-in-override-reason',
    label: 'Screen-in override reason',
    values: [
      { key: 'court-order', label: 'Court order for an investigation' },
      { key: 'law-enforcement', label: 'Law enforcement request for a joint investigation' },
      { key: 'prior-reports', label: 'Pattern of prior reports on the family' },
      { key: 'vulnerable-child', label: 'Child especially vulnerable (age, disability or medical need)' },
      { key: 'other', label: 'Other (specify)' },
    ],
  },
  {
    key: 'sdm-worker-request',
    label: "Intake worker's recommendation",
    values: [
      { key: 'agree', label: 'Agree with the screening tool result' },
      { key: 'faster', label: 'Request a faster response' },
      { key: 'screen-out', label: 'Request screen-out' },
    ],
  },
  {
    key: 'screening-recommendation',
    label: 'Screening recommendation',
    values: [
      { key: 'screen-in', label: 'Screen in' },
      { key: 'screen-out', label: 'Screen out' },
      { key: 'non-cps', label: 'Accept as non-CPS (risk of harm services)' },
    ],
  },
];
