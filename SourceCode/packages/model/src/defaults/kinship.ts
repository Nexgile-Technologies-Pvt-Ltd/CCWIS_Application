import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { RFS_REPORT } from './rfs.js';

/**
 * Increment 173 (CJAMS regression suite Kinship r15 and Kinship Navigator document image16:
 * Reporter First Name*, Last Name*, Role*): the request-for-services report workflow with the
 * reporter required. Kinship reports made before keep rfs.report.
 */
export const KIN_REPORT: WorkflowDefinition = {
  ...RFS_REPORT,
  key: 'kin.report',
  version: 1,
  transitions: RFS_REPORT.transitions.map((t) =>
    t.action === 'submit' ? { ...t, guards: [...(t.guards ?? []), 'reporter-recorded'] } : t,
  ),
};

/**
 * Kinship navigation (model2.json `kinship-navigation`, FD 04; increment 19): informal kinship
 * caregivers are connected to benefits, legal, school and community resources by a kinship
 * navigator. Built from configuration on the request-for-services path: an intake purpose with its
 * details form, a `kin` case type whose sub-program (formal, informal, none) comes from the intake,
 * and a service plan without the foster care candidacy determination.
 */
/**
 * Increment 175 (CJAMS regression suites, sheet Kinship TC_Kinship_001 r7-14; Kinship Navigator
 * document "two type of request"; screen-to-column mapping Intake rows 15-18): the request is "I&R"
 * (with the I&R Sub Type* Formal or Informal) or "Kinship Navigation Services"; under the "Kinship
 * Navigation" banner: Type of Service Requested and Suggested Type of Resource (optional, the CJAMS
 * lists), Referral For Local Dept Services Yes / No (No asks the reason), Comments. The sub type
 * sets the case's Program Sub Area (Formal, Informal; Kinship Navigation Services: None).
 */
export const KIN_DETAILS: FormDefinition = {
  key: 'kin.details',
  // v2 (increment 175): the CJAMS fields; "Kinship navigation program", the product's three-value
  // service list and seven-value resource list, "Caregiver's relationship to the child*" and "The
  // child is in the agency's custody" are retired (answers saved on v1 keep their form version).
  version: 2,
  sections: [
    {
      key: 'request',
      label: 'Kinship Navigation',
      fields: [
        {
          key: 'requestType',
          label: 'Type of request',
          type: 'radio',
          required: true,
          codeTable: 'kin-request-type',
        },
        {
          key: 'irSubType',
          label: 'I&R Sub Type',
          type: 'radio',
          required: true,
          codeTable: 'kin-ir-subtype',
          visibleWhen: { field: 'requestType', equals: 'ir' },
        },
        {
          key: 'serviceTypeRequested',
          label: 'Type of Service Requested',
          type: 'select',
          codeTable: 'service-type-requested',
        },
        {
          key: 'suggestedResource',
          label: 'Suggested Type of Resource',
          type: 'select',
          codeTable: 'suggested-resource-type',
        },
        {
          key: 'referralLocalDept',
          label: 'Referral For Local Dept Services',
          type: 'radio',
          codeTable: 'yes-no',
        },
        {
          key: 'reasonNotReferring',
          label: 'Reason for Not Referring Local Dept Services',
          type: 'textarea',
          maxLength: 2000,
          visibleWhen: { field: 'referralLocalDept', equals: 'no' },
        },
        { key: 'comments', label: 'Comments', type: 'textarea', maxLength: 4000 },
      ],
    },
  ],
};

/** The kinship service plan: goals, objectives and actions, without a candidacy determination. */
export const KIN_SERVICE_PLAN: WorkflowDefinition = {
  key: 'kin.service-plan',
  version: 1,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'approved', label: 'Approved', terminal: true },
    { key: 'returned', label: 'Returned for changes' },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'submitted',
      roles: ['casework.case.use'],
      guards: ['has-goal-objective-action'],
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

/**
 * Changing a case's sub-program (FD 04 "Program Assignment"): which values are allowed, and the
 * contact that must be on the case first.
 *
 * v2 (increment 190, KIN-40; Kinship Navigator document "Program Assignment", image28): the
 * checklist message CJAMS shows, and the second item "All Service Logs for Persons with Kinship
 * Navigation Services Program Assignment are end dated" (`serviceLogsEnded`: every service log on
 * the case has its actual end date).
 */
export const PROGRAM_CHANGE: DecisionTable = {
  key: 'casework.program-change',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['programArea'],
  outputs: [
    'codeTable',
    'requiredContactPurpose',
    'requiredContactLabel',
    'serviceLogsEnded',
    'serviceLogsLabel',
    'checklistMessage',
  ],
  rules: [
    {
      id: 'kinship',
      when: [{ eq: 'kinship-navigation' }],
      then: {
        codeTable: 'kin-program',
        requiredContactPurpose: 'kinship-navigation',
        requiredContactLabel: 'Attempted or Completed Kinship Navigation Services Contact Note',
        serviceLogsEnded: true,
        serviceLogsLabel:
          'All Service Logs for Persons with Kinship Navigation Services Program Assignment are end dated',
        checklistMessage:
          'A Check mark indicates that the activity has been completed. All unchecked items must be completed for program assignment end date to be saved',
      },
    },
    {
      id: 'none',
      when: [{ any: true }],
      then: {
        codeTable: '',
        requiredContactPurpose: '',
        requiredContactLabel: '',
        serviceLogsEnded: false,
        serviceLogsLabel: '',
        checklistMessage: '',
      },
    },
  ],
};

export const KIN_CODE_TABLES: readonly CodeTableDefault[] = [
  // Increment 175 (CJAMS Kinship suite r7-8, r24, r71, r117).
  {
    key: 'kin-request-type',
    label: 'Kinship navigation request',
    values: [
      { key: 'ir', label: 'I&R' },
      { key: 'kinship-navigation-services', label: 'Kinship Navigation Services' },
    ],
  },
  {
    key: 'kin-ir-subtype',
    label: 'I&R sub type',
    values: [
      { key: 'formal', label: 'Formal' },
      { key: 'informal', label: 'Informal' },
    ],
  },
  {
    // The Decision tab's SUB TYPES for a kinship intake.
    key: 'kin-decision-subtype',
    label: 'Kinship navigation sub type',
    values: [
      { key: 'formal', label: 'I&R Formal' },
      { key: 'informal', label: 'I&R Informal' },
      { key: 'kinship-navigation-services', label: 'Kinship Navigation Services' },
    ],
  },
  {
    key: 'kin-program',
    label: 'Kinship navigation program',
    values: [
      { key: 'formal', label: 'Formal' },
      { key: 'informal', label: 'Informal' },
      { key: 'none', label: 'None' },
    ],
  },
  {
    key: 'kin-service',
    label: 'Kinship navigation service',
    values: [
      { key: 'information-referral-formal', label: 'Information and referral (formal)' },
      { key: 'information-referral-informal', label: 'Information and referral (informal)' },
      { key: 'kinship-navigation', label: 'Kinship navigation services' },
    ],
  },
  {
    key: 'kin-resource',
    label: 'Type of resource',
    values: [
      { key: 'financial', label: 'Financial assistance and benefits' },
      { key: 'legal', label: 'Legal help (custody, guardianship)' },
      { key: 'school', label: 'School enrollment and education' },
      { key: 'health', label: 'Health and mental health' },
      { key: 'support-group', label: 'Caregiver support group' },
      { key: 'housing', label: 'Housing' },
      { key: 'other', label: 'Other' },
    ],
  },
];

export const KIN_FORMS = [KIN_DETAILS] as const;
export const KIN_WORKFLOWS = [KIN_REPORT, KIN_SERVICE_PLAN] as const;
export const KIN_RULES = [PROGRAM_CHANGE] as const;
