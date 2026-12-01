import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { IR_CODE_TABLES } from './info-referral.code-tables.js';

/**
 * Information and Referral intake (workflow 4, model2.json flow `information-and-referral`) as product
 * defaults. An I&R report records a request for information or a referral to community resources and
 * opens no case.
 *
 * Increment 173 (CJAMS regression suite "Information & Referral" TC_I&R_01; screen-to-column mapping
 * Intake rows 45-61): the Narrative tab holds the REQUESTER DETAILS (Zip code* or "Refuses to share
 * Zipcode"), the NARRATIVE*, the History Clearance Information* and the I&R checkboxes (none
 * required); the Decision tab the Status "Recommended to Close I&R" (set and greyed), Action taken,
 * Agency type and the intake recommendation. The suite walks no supervisor step: the record is under
 * "Closed at intake" after the worker's submit, while the model names a supervisor decision. The
 * product keeps the supervisor's approval (the safer default; open question).
 */
export const INFO_REFERRAL_REPORT: WorkflowDefinition = {
  key: 'info-referral.report',
  // v2 (increment 119; CJAMS application overview): an approved I&R ends "Closed at intake".
  // v3 (increment 173): the requester's zip code and the History Clearance Information are required;
  // the details (the I&R checkboxes, Action taken, Agency type) are optional.
  version: 3,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'pending-approval', label: 'Waiting for the supervisor' },
    { key: 'returned', label: 'Returned to intake worker' },
    { key: 'screened-in', label: 'Closed at intake', terminal: true },
    { key: 'screened-out', label: 'Closed without action', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'pending-approval',
      roles: ['intake.report.use'],
      guards: [
        'narrative-recorded',
        'requester-recorded',
        'history-clearance-recorded',
        'delay-reason-when-late',
      ],
    },
    {
      action: 'screen-in',
      from: ['pending-approval'],
      to: 'screened-in',
      approval: { approverRoles: ['intake.report.decide'] },
    },
    {
      action: 'screen-out',
      from: ['pending-approval'],
      to: 'screened-out',
      approval: { approverRoles: ['intake.report.decide'] },
    },
    { action: 'return', from: ['pending-approval'], to: 'returned', roles: ['intake.report.decide'] },
  ],
};

/**
 * What the intake worker records for an I&R request (increment 173, CJAMS): the I&R checkboxes
 * (mapping row 55, 35 values, none required), then Action taken and Agency type (suite r15). The
 * sources show one value of each of the last two lists; the rest are SYN placeholders the agency
 * replaces (open question).
 */
export const INFO_REFERRAL_DETAILS: FormDefinition = {
  key: 'info-referral.details',
  // v2 (increment 173): the CJAMS fields; the product proposal (type of request, main area of
  // need, information given, follow-up) is retired. Answers saved on v1 keep their form version.
  version: 2,
  sections: [
    {
      key: 'request',
      label: 'Information and referral',
      fields: [{ key: 'irTypes', label: 'I&R', type: 'multiselect', codeTable: 'ir-checkbox' }],
    },
    {
      key: 'action',
      label: 'Action taken',
      fields: [
        { key: 'actionTaken', label: 'Action taken', type: 'select', codeTable: 'ir-action-taken' },
        { key: 'agencyType', label: 'Agency type', type: 'select', codeTable: 'ir-agency-type' },
      ],
    },
  ],
};

/**
 * Which report workflow an intake purpose uses (PR5), whether screen-in opens a case, and the
 * details form the purpose records. Agencies add purposes (e.g. request for services) here.
 */
export const REPORT_WORKFLOW: DecisionTable = {
  key: 'intake.report-workflow',
  // v2: adds ROA-CPS and each purpose's screening table. v3: adds request for services and
  // caseKind (investigation or service case: which module screen-in opens a case in).
  // v4 (increment 17): caseType (which casework.case-config row a service case opens) and SEN.
  // v5 (increment 19): kinship navigation, and subProgramField (the details answer that sets the
  // case's sub-program area).
  // v6 (increment 85): screeningForm, the SDM instrument the purpose completes before submitting.
  // v7 (increment 123): the in-home sub-types set the RFS case's sub-program (intake.sub-program-map).
  // v8 (increment 173): ROA-CPS is not screened and closes at intake unless intake.case-routing
  // opens a case; kinship navigation has its own report workflow; detailsLabel names the tab of the
  // details form (CJAMS "ROA CPS"). The substance-exposed-newborn row stays for the reports made
  // with that purpose; new SEN reports are CPS reports (CJAMS SEN document).
  // v9 (increment 175): kinship's sub program from the I&R Sub Type (v1 answers: the program).
  version: 9,
  hitPolicy: 'UNIQUE',
  inputs: ['purpose'],
  outputs: [
    'workflowKey',
    'label',
    'opensCase',
    'detailsForm',
    'screeningTable',
    'caseKind',
    'caseType',
    'subProgramField',
    'screeningForm',
    'detailsLabel',
  ],
  rules: [
    {
      id: 'cps',
      when: [{ eq: 'cps' }],
      then: {
        workflowKey: 'cps-ir.report',
        label: 'Child protective services',
        opensCase: true,
        detailsForm: '',
        screeningTable: 'cps-ir.screening-response',
        caseKind: 'investigation',
        screeningForm: 'cps-ir.sdm-screening',
      },
    },
    {
      id: 'roa-cps',
      when: [{ eq: 'roa-cps' }],
      then: {
        workflowKey: 'roa-cps.report',
        label: 'Request of assistance (CPS)',
        opensCase: false,
        detailsForm: 'roa-cps.details',
        screeningTable: '',
        caseKind: '',
        detailsLabel: 'ROA CPS',
      },
    },
    {
      id: 'request-for-services',
      when: [{ eq: 'request-for-services' }],
      then: {
        workflowKey: 'rfs.report',
        label: 'Request for services',
        opensCase: true,
        detailsForm: 'rfs.details',
        // SDM is stored for RFS in the reference, but no RFS screening rule is documented (Q7-1).
        screeningTable: '',
        caseKind: 'service',
        caseType: 'in-home',
        subProgramField: 'inHomeSubtypes',
      },
    },
    {
      id: 'substance-exposed-newborn',
      when: [{ eq: 'substance-exposed-newborn' }],
      then: {
        workflowKey: 'rfs.report',
        label: 'Substance-exposed newborn',
        opensCase: true,
        detailsForm: 'sen.details',
        screeningTable: '',
        caseKind: 'service',
        caseType: 'sen',
      },
    },
    {
      id: 'kinship-navigation',
      when: [{ eq: 'kinship-navigation' }],
      then: {
        workflowKey: 'kin.report',
        label: 'Kinship navigation services',
        opensCase: true,
        detailsForm: 'kin.details',
        screeningTable: '',
        caseKind: 'service',
        caseType: 'kin',
        subProgramField: 'irSubType,program',
        detailsLabel: 'Kinship Navigation',
      },
    },
    {
      id: 'information-referral',
      when: [{ eq: 'information-referral' }],
      then: {
        workflowKey: 'info-referral.report',
        label: 'Information and referral',
        opensCase: false,
        detailsForm: 'info-referral.details',
        screeningTable: '',
        caseKind: '',
        detailsLabel: 'Information and referral',
      },
    },
  ],
};

export const INFO_REFERRAL_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    // Increment 126 (CJAMS RFS and I&R submit: the worker's recommendation to the supervisor).
    // Product defaults; an agency replaces them with its own list.
    key: 'intake-worker-recommendation',
    label: 'Intake worker recommendation',
    values: [
      { key: 'approve', label: 'Recommend approval' },
      { key: 'close', label: 'Recommend closing at intake' },
      { key: 'refer', label: 'Recommend referral to another agency' },
    ],
  },
  {
    key: 'intake-purpose',
    label: 'Intake purpose',
    // Increment 173 (CJAMS SEN document: "The purpose of the intake should always be Child
    // Protective Services"): "Substance-exposed newborn" is retired; a SEN is a CPS report with the
    // child's SEN flag. Reports made with it keep their purpose and its label.
    // Increment 190 (ROA-1; CJAMS Functional Handbook §2 "Purpose Type under Intake / Referral",
    // ROA suite ROAIS-002 r4): the five CJAMS purposes with the CJAMS labels, in the handbook's
    // order. The handbook prints "Child Protection Services"; the CJAMS screen (Risk of Harm document
    // image10) reads "Child Protective Services", which is kept (open question Q190-1).
    values: [
      { key: 'cps', label: 'Child Protective Services' },
      { key: 'information-referral', label: 'Information and Referral' },
      { key: 'kinship-navigation', label: 'Kinship Navigation' },
      { key: 'request-for-services', label: 'Request for Services' },
      { key: 'roa-cps', label: 'ROA-CPS' },
    ],
  },
  ...IR_CODE_TABLES,
];

export const INFO_REFERRAL_WORKFLOWS = [INFO_REFERRAL_REPORT] as const;
export const INFO_REFERRAL_RULES = [REPORT_WORKFLOW] as const;
export const INFO_REFERRAL_FORMS = [INFO_REFERRAL_DETAILS] as const;
