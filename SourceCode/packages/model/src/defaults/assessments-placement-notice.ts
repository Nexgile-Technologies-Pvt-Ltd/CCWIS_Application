import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldCondition, FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import {
  ANY,
  area,
  check,
  date,
  filledFrom,
  fromPerson,
  onYes,
  personColumn,
  radio,
  REQUIRED,
  select,
  text,
  YES,
  yesNo,
} from './assessments-placement-common.js';

/**
 * Increment 210 B (docs/briefs/instruments/210.md): the Notification of Placement Entry and Exit
 * Receipt (catalogue template `placement-entry-exit-notification`). The screen share was off in the
 * video, so the fields come from the narration with clean labels. Signed at entry and at exit (an
 * exit is recorded on a copy of the entry notice, or a new notice). A saved ENTRY raises the save
 * follow-up `out-of-home-safety-assessment` for the child (`assessment.placement-notice-follow-up`).
 *
 * The notice drives payment in the reference; this increment changes no payment (finance link left
 * for a follow-up with a second review, docs/briefs/increment-209-210.md).
 */

const ENTRY: FieldCondition = { field: 'entryType', equals: 'entry' };
const EXIT: FieldCondition = { field: 'entryType', equals: 'exit' };

const NOTICE: readonly FieldDefinition[] = [
  date('startOn', 'Start date', {
    prefill: 'today',
    required: true,
    requiredMessage: 'Please select Start date',
  }),
  radio('entryType', 'Entry type', 'placement-entry-type', { required: true, requiredMessage: REQUIRED }),
  {
    key: 'child',
    label: 'Child',
    type: 'grid',
    addLabel: 'Add child',
    minRows: 1,
    prefillRows: 'children',
    requiredMessage: 'Please select the child',
    columns: [
      personColumn('personId', 'Child', 'case.children', { required: true, subject: true }),
      fromPerson('dob', 'DOB', 'personId', 'dob'),
      select('gender', 'Gender', 'sex'),
      fromPerson('clientId', 'Person ID', 'personId', 'clientId'),
    ],
  },
  {
    key: 'entryAt',
    label: 'Entry date and time',
    type: 'datetime',
    visibleWhen: ENTRY,
    requiredWhen: ENTRY,
    requiredMessage: 'Please select Entry date and time',
  },
  {
    key: 'exitAt',
    label: 'Exit date and time',
    type: 'datetime',
    visibleWhen: EXIT,
    requiredWhen: EXIT,
    requiredMessage: 'Please select Exit date and time',
  },
  text('providerName', 'Provider organization name', {
    required: true,
    requiredMessage: 'Please enter Provider organization name',
  }),
  text('providerId', 'Provider ID', { maxLength: 40 }),
  text('providerPaymentAddress', 'Provider payment address', { maxLength: 300 }),
  text('residesWith', 'Residence: who the child lives with'),
  text('residenceAddress', 'Residence: physical address', { maxLength: 300 }),
  text('programSite', 'Program site (optional)'),
  select('placementType', 'Placement type', 'placement-setting', {
    required: true,
    requiredMessage: REQUIRED,
  }),
  select('rateType', 'Payment rate (rate type)', 'board-rate-type'),
  check('minorMotherInfant', 'Minor mother–infant placement'),
  check('siblingSameCare', 'Sibling entering in the same care type'),
  yesNo('additionalServices', 'Additional services to be invoiced'),
  area('additionalServicesDetails', 'Additional services details', {
    visibleWhen: onYes('additionalServices'),
  }),
  filledFrom('representativeName', 'Representative completing the form: name', 'user.name'),
  filledFrom('representativeAgency', 'Representative completing the form: agency', 'case.ldss'),
  filledFrom('representativePhone', 'Representative completing the form: phone', 'worker.phone', {
    maxLength: 30,
  }),
  {
    key: 'followUp',
    label: 'Follow-up',
    type: 'decision',
    codeTable: 'assessment-save-follow-up',
    decision: { table: 'assessment.placement-notice-follow-up', output: 'followUp', manual: [] },
  },
];

const SIGNATURES: readonly FieldDefinition[] = [
  { key: 'entrySignature', label: 'Signature at entry', type: 'signature', visibleWhen: ENTRY },
  { key: 'entrySignedAt', label: 'Signed at entry: date and time', type: 'datetime', visibleWhen: ENTRY },
  { key: 'exitSignature', label: 'Signature at exit', type: 'signature', visibleWhen: EXIT },
  { key: 'exitSignedAt', label: 'Signed at exit: date and time', type: 'datetime', visibleWhen: EXIT },
  area('caseworkerComments', 'Comments'),
];

export const PLACEMENT_NOTICE: FormDefinition = {
  key: 'assessment.placement-notice',
  version: 1,
  facts: { placementEntry: { anyOf: ['entryType'], equals: 'entry' } },
  sections: [
    { key: 'notice', label: 'Notification of Placement Entry and Exit Receipt', fields: NOTICE },
    { key: 'signatures', label: 'Signatures', approval: true, fields: SIGNATURES },
  ],
};

/** A placement entry requires an out-of-home safety assessment (raised when the entry is saved). */
export const PLACEMENT_NOTICE_FOLLOW_UP: DecisionTable = {
  key: 'assessment.placement-notice-follow-up',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['placementEntry'],
  outputs: ['followUp'],
  rules: [
    { id: 'entry', when: [YES], then: { followUp: 'out-of-home-safety-assessment' } },
    { id: 'none', when: [ANY], then: { followUp: 'none' } },
  ],
};
