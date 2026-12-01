import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionRule, DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import { TRANSITION_PLAN_FORM, TRANSITION_PLAN_SECTIONS } from './transition-plan-form.js';

export { TRANSITION_PLAN_CODE_TABLES } from './transition-plan-codes.js';
export {
  INSURANCE_GRID,
  OFFICIAL_DOCUMENTS_GRID,
  TRANSITION_PLAN_FORM,
  TRANSITION_PLAN_SECTIONS,
} from './transition-plan-form.js';

/**
 * Increment 240 (out-of-home spec OOH-47, OOH-48, OOH-49; spec part B, B14 "Youth transition plan
 * (all youth 14 and over)"): the youth transition plan (YTP), "My Youth Transition Plan & Meeting
 * Summary", under the service case's Services tab.
 *
 * - Who: a youth of the case aged `minAge` (14) or over today (`casework.transition-plan-eligibility`).
 * - "+Youth Transition Plan" opens the Version Generation Filters: Period Range (a time frame of
 *   `casework.plan-time-frame`, counted from the youth's removal) or Date Range (start and end).
 *   The version starts as a Draft.
 * - The left domain menu (`casework.transition-plan-menu`) lists the sections of the form
 *   `casework.transition-plan`, each with its own Save and its own message.
 * - The automatic fields and their sources are rows of `casework.transition-plan-fields`; every
 *   other field is user input.
 * - Send For Approval goes to a chosen supervisor (workflow `casework.transition-plan`); Copy
 *   Version makes a new Draft with the user input of the source version and the automatic fields
 *   read again.
 */

export const TRANSITION_PLAN_WORKFLOW: WorkflowDefinition = {
  key: 'casework.transition-plan',
  version: 1,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'submitted', label: 'Pending' },
    { key: 'returned', label: 'Returned' },
    { key: 'approved', label: 'Approved' },
    { key: 'superseded', label: 'Historic', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'submitted',
      roles: ['casework.case.use'],
      guards: ['youth-age', 'required-answered', 'youth-signed-document'],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
  ],
};

/** B14 "all youth 14 and over": the youngest age a plan may be made for (rules are data). */
export const TRANSITION_PLAN_ELIGIBILITY: DecisionTable = {
  key: 'casework.transition-plan-eligibility',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['plan'],
  outputs: ['minAge'],
  rules: [{ id: 'transition-plan', when: [{ any: true }], then: { minAge: 14 } }],
};

/**
 * The left domain menu (B14): each section's label, the heading it sits under (EDUCATION &
 * EMPLOYMENT, WELL-BEING & CIVIC ENGAGEMENT; empty = no heading), its order and the message its
 * Save shows. Input `section`; COLLECT. The messages B14 quotes are word for word; the others
 * (Summary, Financial, Safe housing, Community, Connections) follow their pattern.
 */
const MENU: readonly { section: string; group: string; savedMessage: string }[] = [
  { section: 'summary', group: '', savedMessage: 'Summary details entered successfully' },
  {
    section: 'education',
    group: 'EDUCATION & EMPLOYMENT',
    savedMessage: 'Education details entered successfully',
  },
  {
    section: 'employment',
    group: 'EDUCATION & EMPLOYMENT',
    savedMessage: 'Employment details entered successfully',
  },
  { section: 'transportation', group: '', savedMessage: 'Transportation entered successfully' },
  { section: 'documentation', group: '', savedMessage: 'Documentation details entered successfully' },
  { section: 'financial', group: '', savedMessage: 'Financial details entered successfully' },
  { section: 'housing', group: '', savedMessage: 'Housing details entered successfully' },
  {
    section: 'community',
    group: 'WELL-BEING & CIVIC ENGAGEMENT',
    savedMessage: 'Community details entered successfully',
  },
  {
    section: 'self-care',
    group: 'WELL-BEING & CIVIC ENGAGEMENT',
    savedMessage: 'Health details entered successfully',
  },
  { section: 'connections', group: '', savedMessage: 'Connections details entered successfully' },
  { section: 'meeting', group: '', savedMessage: 'YTP Meeting details entered successfully' },
];

export const TRANSITION_PLAN_MENU: DecisionTable = {
  key: 'casework.transition-plan-menu',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['plan'],
  outputs: ['section', 'group', 'order', 'savedMessage'],
  rules: MENU.map((m, i): DecisionRule => ({
    id: m.section,
    when: [{ any: true }],
    then: { section: m.section, group: m.group, order: i + 1, savedMessage: m.savedMessage },
  })),
};

/**
 * The automatic fields of each section and where each comes from (rules are data: an agency may
 * drop a row and the field becomes user input). Input `section`; COLLECT. Outputs `field` (a field
 * of the section), `source` and `sourceLabel` (what the field's info icon shows). Sources:
 * - `person:name` | `person:age` | `person:birthDate` | `person:gender` | `person:school`: the
 *   youth's person record (gender: the Gender value of the profile; school: the current school);
 * - `plan:timeFrame`: the version's own Period Range or Date Range;
 * - `health:<type>` (`condition`, `allergy`, `medication`, `insurance`): the youth's current health
 *   records of that type; `health:provider-first` the first health care provider, and
 *   `health:provider-rest` the others. Health needs the sensitive read, as on the profile;
 * - `permanency:primaryGoal`: the youth's current permanency plan (the approved version, else the
 *   latest), shown as its `ytp-permanency-plan` value (`casework.transition-plan-permanency`).
 */
type FieldRow = { readonly field: string; readonly source: string; readonly sourceLabel: string };

const FIELDS: Readonly<Partial<Record<(typeof TRANSITION_PLAN_SECTIONS)[number], readonly FieldRow[]>>> = {
  summary: [
    {
      field: 'timeFrame',
      source: 'plan:timeFrame',
      sourceLabel: 'Automatic: the period or date range chosen when the version was created',
    },
    {
      field: 'legalName',
      source: 'person:name',
      sourceLabel: "Automatic: the youth's name on the person record",
    },
    {
      field: 'age',
      source: 'person:age',
      sourceLabel: "Automatic: worked out from the youth's date of birth",
    },
    {
      field: 'birthDate',
      source: 'person:birthDate',
      sourceLabel: "Automatic: the date of birth on the youth's person record",
    },
    {
      field: 'genderIdentity',
      source: 'person:gender',
      sourceLabel: "Automatic: the Gender on the youth's person record",
    },
  ],
  education: [
    {
      field: 'school',
      source: 'person:school',
      sourceLabel: "Automatic: the current school on the youth's Education record",
    },
  ],
  'self-care': [
    {
      field: 'healthInformation',
      source: 'health:condition',
      sourceLabel: "Automatic: the youth's current diagnoses and conditions (person Health)",
    },
    {
      field: 'insuranceOnRecord',
      source: 'health:insurance',
      sourceLabel: "Automatic: the youth's current health insurance records (person Health)",
    },
    {
      field: 'primaryDoctor',
      source: 'health:provider-first',
      sourceLabel: "Automatic: the first current health care provider on the youth's Health records",
    },
    {
      field: 'otherProviders',
      source: 'health:provider-rest',
      sourceLabel: "Automatic: the other current health care providers on the youth's Health records",
    },
    {
      field: 'prescriptions',
      source: 'health:medication',
      sourceLabel: "Automatic: the youth's current medications (person Health)",
    },
    {
      field: 'allergies',
      source: 'health:allergy',
      sourceLabel: "Automatic: the youth's current allergies (person Health)",
    },
  ],
  connections: [
    {
      field: 'permanencyPlan',
      source: 'permanency:primaryGoal',
      sourceLabel: "Automatic: the primary goal of the youth's current permanency plan",
    },
  ],
};

export const TRANSITION_PLAN_FIELDS: DecisionTable = {
  key: 'casework.transition-plan-fields',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['section'],
  outputs: ['field', 'source', 'sourceLabel'],
  rules: Object.entries(FIELDS).flatMap(([section, rows]) =>
    (rows ?? []).map((r): DecisionRule => ({
      id: `${section}-${r.field}`,
      when: [{ eq: section }],
      then: { field: r.field, source: r.source, sourceLabel: r.sourceLabel },
    })),
  ),
};

/** "My Primary Permanency Plan": the permanency goal (`permanency-goal`) as the YTP's four values. */
const PERMANENCY: readonly [string, string][] = [
  ['reunification', 'reunification'],
  ['adoption', 'adoption'],
  ['adoption-relative', 'adoption'],
  ['adoption-non-relative', 'adoption'],
  ['guardianship', 'guardianship'],
  ['guardianship-relative', 'guardianship'],
  ['guardianship-non-relative', 'guardianship'],
  ['appla', 'appla'],
];

export const TRANSITION_PLAN_PERMANENCY: DecisionTable = {
  key: 'casework.transition-plan-permanency',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['goal'],
  outputs: ['plan'],
  rules: PERMANENCY.map(([goal, plan]) => ({ id: goal, when: [{ eq: goal }], then: { plan } })),
};

export const TRANSITION_PLAN_WORKFLOWS: readonly WorkflowDefinition[] = [TRANSITION_PLAN_WORKFLOW];
export const TRANSITION_PLAN_FORMS: readonly FormDefinition[] = [TRANSITION_PLAN_FORM];
export const TRANSITION_PLAN_RULES: readonly DecisionTable[] = [
  TRANSITION_PLAN_ELIGIBILITY,
  TRANSITION_PLAN_MENU,
  TRANSITION_PLAN_FIELDS,
  TRANSITION_PLAN_PERMANENCY,
];
