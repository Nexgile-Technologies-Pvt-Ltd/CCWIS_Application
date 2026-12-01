import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 172 (CJAMS CPS-IR "Appeal and Expungement"; fidelity audit rows APX-5–23): an appeal is
 * recorded per alleged maltreator and allegation (CJAMS table `investigationallegationmaltreators`),
 * through a chain of stages, each with its own fields (screen-to-column mapping, sheet Appeal). The
 * stages, their forms, the decisions and the dropdown lists are configuration: an agency renames a
 * stage (its own courts), changes a stage's form or replaces a placeholder list by change package.
 *
 * Lists the sources do not give are SYNTHETIC PLACEHOLDERS (keys `syn-…`, labels "(SYN placeholder)")
 * until the agency loads its own (open question Q-172-1).
 */

/**
 * S3-EXP rows 11–16 ("special user"): reads expunged records and gets "Show expunged cases" in search.
 * No product role holds it; an agency grants it to the few named users it chooses (role configuration).
 */
export const EXPUNGED_READ = 'investigation.expunged.read';

const v = (key: string, label: string) => ({ key, label });
const syn = (key: string, label: string) => v(`syn-${key}`, `${label} (SYN placeholder)`);

/** The stage keys, in their order (the code table `appeal-stage` gives the agency's names). */
export const APPEAL_STAGES = [
  'supervisory-conference',
  'administrative-hearing',
  'circuit-court',
  'intermediate-appellate-court',
  'highest-court',
] as const;

export const APPEAL_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'appeal-stage',
    label: 'Appeal stage',
    // The sources name only Maryland's bodies (Q-172-2). Increment 194: the product default is the
    // generic role of each body; an agency renames a stage to its own body in this code table.
    values: [
      v('supervisory-conference', 'Supervisory Conference'),
      v('administrative-hearing', 'Administrative hearing'),
      v('circuit-court', 'Circuit Court (trial court)'),
      v('intermediate-appellate-court', 'Intermediate appellate court'),
      v('highest-court', 'Highest state court'),
    ],
  },
  {
    key: 'appeal-stage-decision',
    label: 'Appeal decision',
    // CJAMS shows a finding as the OAH decision ("Unsubstantiated", FD01 image 38; S3-IR row 64);
    // "upheld" is FD01's wording. The other CJAMS values are not in the sources (Q-172-1).
    values: [
      v('upheld', 'Upheld (finding unchanged)'),
      v('indicated', 'Indicated'),
      v('unsubstantiated', 'Unsubstantiated'),
      v('ruled-out', 'Ruled Out'),
      syn('dismissed', 'Dismissed'),
      syn('withdrawn', 'Withdrawn'),
    ],
  },
  {
    key: 'appeal-not-held-reason',
    label: 'Reason the hearing was not held',
    values: [
      syn('withdrawn', 'Appeal withdrawn'),
      syn('dismissed', 'Dismissed'),
      syn('postponed', 'Postponed'),
    ],
  },
  {
    key: 'appeal-hearing-location',
    label: 'Hearing location',
    values: [syn('location-1', 'SYN hearing location 1'), syn('location-2', 'SYN hearing location 2')],
  },
  {
    key: 'appeal-agency-attorney',
    label: 'Agency attorney',
    values: [syn('attorney-1', 'SYN agency attorney 1'), syn('attorney-2', 'SYN agency attorney 2')],
  },
  {
    key: 'appeal-court',
    label: 'Court',
    values: [syn('court-1', 'SYN trial court 1'), syn('court-2', 'SYN trial court 2')],
  },
  {
    key: 'appeal-local-department',
    label: 'Local department that owns the case',
    values: [syn('department-1', 'SYN local department 1'), syn('department-2', 'SYN local department 2')],
  },
  {
    key: 'appeal-appellant-party',
    label: 'Appealed by',
    values: [v('local-department', 'Local department'), v('alleged-maltreator', 'Alleged maltreator')],
  },
  {
    key: 'appeal-motion-status',
    label: 'Motion',
    values: [v('denied', 'Motion denied'), v('granted', 'Motion granted'), v('pending', 'Motion pending')],
  },
  {
    key: 'appeal-certiorari-status',
    label: 'Certiorari',
    values: [v('granted', 'Cert. granted'), v('denied', 'Cert. denied')],
  },
  {
    key: 'appeal-finalize-status',
    label: 'Finalization',
    values: [v('saved', 'Saved'), v('approved', 'Approved')],
  },
];

const date = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'date',
  ...extra,
});
const box = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'checkbox',
  ...extra,
});
const text = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'text',
  maxLength: 200,
  ...extra,
});
const pick = (
  key: string,
  label: string,
  codeTable: string,
  extra: Partial<FieldDefinition> = {},
): FieldDefinition => ({ key, label, type: 'select', codeTable, ...extra });
const narrative = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  maxLength: 8000,
  ...extra,
});
const yesNo = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
});
const when = (field: string, equals: string | boolean) => ({ visibleWhen: { field, equals } });

const stageForm = (stage: string, fields: readonly FieldDefinition[]): FormDefinition => ({
  key: `cps-ir.appeal-stage.${stage}`,
  version: 1,
  sections: [{ key: stage, label: 'Appeal', fields }],
});

/** MAP-APL rows 2–11 (Supervisory Conference). */
const SUPERVISORY_CONFERENCE = stageForm('supervisory-conference', [
  date('noticeSentOn', 'Date Notice Sent Out'),
  box('conferenceHeld', 'Conference Held'),
  date('conferenceOn', 'Date of Scheduled Conference'),
  pick('decision', 'Conference Decision', 'appeal-stage-decision'),
  pick('maltreatmentType', 'Maltreatment Type', 'maltreatment-type'),
  box('appealFormSent', 'Appeal Form Sent'),
  date('appealFormSentOn', 'Appeal Form Sent Date', when('appealFormSent', true)),
  box('summarySent', 'Summary Sent'),
  box('appealedToNext', 'Appealed to administrative hearing'),
  narrative('narrative', 'Narrative'),
]);

/** MAP-APL rows 15–36 (OAH – Office of Administrative Hearings). */
const ADMINISTRATIVE_HEARING = stageForm('administrative-hearing', [
  date('noticeOn', 'Date on Administrative Hearing Notice'),
  yesNo('hearingHeld', 'Hearing Held'),
  pick('notHeldReason', 'Reason', 'appeal-not-held-reason', when('hearingHeld', 'no')),
  date('hearingOn', 'Scheduled Hearing Date', when('hearingHeld', 'yes')),
  text('modifications', 'Modifications Made'),
  box('compliedWithDecision', 'Complied with Administrative Hearing Decision'),
  text('caseNumber', 'Case Number', { maxLength: 60 }),
  date('decisionOn', 'Administrative Hearing Decision Date'),
  pick('decision', 'Administrative Hearing Decision', 'appeal-stage-decision'),
  pick('maltreatmentType', 'Maltreatment Type', 'maltreatment-type'),
  pick('agencyAttorney', 'Name of Local Agency Attorney', 'appeal-agency-attorney'),
  pick('hearingLocation', 'Hearing Location', 'appeal-hearing-location'),
  narrative('decisionNarrative', 'Hearing Decision Narrative'),
  text('opposingAttorney', 'Opposing Attorney'),
  box('translatorRequired', 'Translator Required?'),
  box('motionFiled', 'Motion for Summary Decision Filed'),
  date('motionFiledOn', 'Motion Filed Date', when('motionFiled', true)),
  {
    key: 'motion',
    label: 'Motion',
    type: 'radio',
    codeTable: 'appeal-motion-status',
    ...when('motionFiled', true),
  },
  date('motionDeniedOn', 'Motion Denied Date', when('motion', 'denied')),
  date('motionGrantedOn', 'Motion Granted Date', when('motion', 'granted')),
  box('decisionAppealed', 'Administrative Hearing Decision Appealed'),
  narrative('narrative', 'Narrative'),
]);

/** The fields the two court stages share (MAP-APL rows 40–56 and 60–74). */
const courtFields = (dateLabel: string, heldLabel: string): FieldDefinition[] => [
  { key: 'appealedBy', label: 'Appealed By', type: 'radio', codeTable: 'appeal-appellant-party' },
  box('directorNotified', 'Notified Local Agency Director'),
  date('directorNotifiedOn', 'Local Agency Notified Date', when('directorNotified', true)),
  date('courtOn', dateLabel),
  yesNo('held', heldLabel),
  pick('notHeldReason', 'Reason', 'appeal-not-held-reason', when('held', 'no')),
];

/** MAP-APL rows 40–56 (Circuit Court). */
const CIRCUIT_COURT = stageForm('circuit-court', [
  ...courtFields('Court Date', 'Hearing Held'),
  box('appealed', 'Appealed'),
  text('caseNumber', 'Case Number', { maxLength: 60 }),
  pick('court', 'Circuit Court', 'appeal-court'),
  pick('decision', 'Decision', 'appeal-stage-decision'),
  date('decisionOn', 'Decision Date'),
  pick('maltreatmentType', 'Maltreatment Type', 'maltreatment-type'),
  text('aagAssigned', 'AAG Assigned'),
  pick('localDepartment', 'Local Agency (that owns the case)', 'appeal-local-department'),
  text('appellantAttorney', 'Appellant Attorney'),
  box('compliedWithDecision', 'Complied with Court Decision'),
  narrative('narrative', 'Narrative'),
]);

/** MAP-APL rows 60–74 (Court of Special Appeals). */
const INTERMEDIATE_APPELLATE_COURT = stageForm('intermediate-appellate-court', [
  ...courtFields('Argument Date', 'Argument Held'),
  box('certiorariFiled', 'Filed Petition for Certiorari'),
  text('caseNumber', 'Case Number', { maxLength: 60 }),
  pick('decision', 'Decision', 'appeal-stage-decision'),
  date('decisionOn', 'Decision Date'),
  pick('maltreatmentType', 'Maltreatment Type', 'maltreatment-type'),
  text('aagAssigned', 'AAG Assigned'),
  text('opposingAttorney', 'Opposing Attorney'),
  box('compliedWithDecision', 'Complied with Decision'),
  narrative('narrative', 'Narrative'),
]);

const granted = when('certiorari', 'granted');
/** MAP-APL rows 78–89 (Court of Appeals): the fields after "Cert. Granted" show only when granted. */
const HIGHEST_COURT = stageForm('highest-court', [
  { key: 'certiorari', label: 'Certiorari', type: 'radio', codeTable: 'appeal-certiorari-status' },
  date('certiorariDeniedOn', 'Certiorari Denied Date', when('certiorari', 'denied')),
  date('certiorariGrantedOn', 'Certiorari Granted Date', granted),
  date('argumentOn', 'Argument Date', granted),
  text('opposingAttorney', 'Opposing Attorney', granted),
  text('caseNumber', 'Case Number', { maxLength: 60, ...granted }),
  pick('decision', 'Decision', 'appeal-stage-decision', granted),
  date('decisionOn', 'Decision Date', granted),
  pick('maltreatmentType', 'Maltreatment Type', 'maltreatment-type', granted),
  pick('aagAssigned', 'AAG Assigned', 'appeal-agency-attorney', granted),
  narrative('narrative', 'Narrative', granted),
]);

export const APPEAL_FORMS: readonly FormDefinition[] = [
  SUPERVISORY_CONFERENCE,
  ADMINISTRATIVE_HEARING,
  CIRCUIT_COURT,
  INTERMEDIATE_APPELLATE_COURT,
  HIGHEST_COURT,
];

/** Each stage's form and the field that holds its decision (an agency adds or replaces stages). */
export const APPEAL_STAGE_TABLE: DecisionTable = {
  key: 'cps-ir.appeal-stages',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['stage'],
  outputs: ['form', 'decisionField'],
  rules: APPEAL_STAGES.map((stage) => ({
    id: stage,
    when: [{ eq: stage }],
    then: { form: `cps-ir.appeal-stage.${stage}`, decisionField: 'decision' },
  })),
};

/**
 * The finding a stage decision gives the allegation (S3-IR row 64: an OAH decision of
 * "Unsubstantiated" changes an indicated finding). '' leaves the finding as it is.
 */
export const APPEAL_DECISION_FINDING: DecisionTable = {
  key: 'cps-ir.appeal-decision-finding',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['decision'],
  outputs: ['finding'],
  rules: [
    { id: 'indicated', when: [{ eq: 'indicated' }], then: { finding: 'indicated' } },
    { id: 'unsubstantiated', when: [{ eq: 'unsubstantiated' }], then: { finding: 'unsubstantiated' } },
    { id: 'ruled-out', when: [{ eq: 'ruled-out' }], then: { finding: 'ruled-out' } },
    { id: 'unchanged', when: [{ any: true }], then: { finding: '' } },
  ],
};

/**
 * Manual expungement by court order (FD01 "Manual Expungement"): what each option does to one
 * allegation. The unnamed options replace the named maltreator with an unnamed person card and set
 * the finding; removing the maltreator takes the allegation and its information off the case for
 * regular users (flagged, never deleted: D1-4).
 */
export const EXPUNGEMENT_OPTION: DecisionTable = {
  key: 'cps-ir.expungement-option',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['action'],
  outputs: ['finding', 'unnamed', 'removeMaltreator'],
  rules: [
    {
      id: 'unsubstantiated-unnamed',
      when: [{ eq: 'change-to-unsubstantiated' }],
      then: { finding: 'unsubstantiated', unnamed: true, removeMaltreator: false },
    },
    {
      id: 'indicated-unnamed',
      when: [{ eq: 'change-to-indicated-unnamed' }],
      then: { finding: 'indicated', unnamed: true, removeMaltreator: false },
    },
    {
      id: 'remove-maltreator',
      when: [{ eq: 'remove-maltreator' }],
      then: { finding: '', unnamed: false, removeMaltreator: true },
    },
  ],
};

/**
 * Allegation types an expunged record keeps for users who may read expunged records (S3-EXP rows
 * 15–16 and 25: Maryland keeps sexual abuse). The rule is a state's; the product default keeps none
 * (open question Q-172-3). An agency adds a rule per type, e.g. `{ eq: 'sexual-abuse' } → true`.
 */
export const EXPUNGED_RETAINED_TYPES: DecisionTable = {
  key: 'cps-ir.expunged-retained-types',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['type'],
  outputs: ['retained'],
  rules: [{ id: 'none', when: [{ any: true }], then: { retained: false } }],
};

export const APPEAL_RULES = [
  APPEAL_STAGE_TABLE,
  APPEAL_DECISION_FINDING,
  EXPUNGEMENT_OPTION,
  EXPUNGED_RETAINED_TYPES,
] as const;
