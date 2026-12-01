import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { prefilled } from './assessments-common.js';
import { say, yesNo } from './assessments-screening.js';

/**
 * Increment 208 (docs/briefs/instruments/208.md B): the Supervised Independent Living Arrangement
 * Application (template key `sila` kept; the label is generic and configurable). For youth aged
 * 16–21 (`assessment.youth-ages`); approval is required. The program that completes the last block
 * is named in this definition ("the Independent Living Program"), so an agency renames it here.
 */

const text = (key: string, label: string, maxLength = 200): FieldDefinition => ({
  key,
  label,
  type: 'text',
  maxLength,
});
const area = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  maxLength: 2000,
});
const radio = (key: string, label: string, codeTable: string): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable,
});
const date = (key: string, label: string): FieldDefinition => ({ key, label, type: 'date' });

const EMPLOYED = { field: 'employmentStatus', in: ['part-time', 'full-time'] } as const;

/** 208 B: Supervised Independent Living Arrangement Application (`sila`). */
export const SILA_APPLICATION: FormDefinition = {
  key: 'assessment.sila',
  version: 3,
  stepper: true,
  sections: [
    {
      key: 'applicant',
      label: 'Applicant',
      icon: 'person',
      fields: [
        say('about', 'Supervised Independent Living Arrangement Application', 'For youth aged 16 to 21.'),
        {
          key: 'applicantRow',
          label: 'Name',
          type: 'grid',
          addLabel: 'Add the applicant',
          minRows: 1,
          requiredMessage: 'Please select Name',
          columns: [
            {
              key: 'person',
              label: 'Name',
              type: 'select',
              optionsFrom: 'case.persons',
              required: true,
              subject: true,
            },
            {
              key: 'dob',
              label: 'Date of birth',
              type: 'text',
              fillFrom: { column: 'person', attribute: 'dob' },
            },
            { key: 'age', label: 'Age', type: 'text', fillFrom: { column: 'person', attribute: 'age' } },
            {
              key: 'address',
              label: 'Address',
              type: 'text',
              maxLength: 300,
              fillFrom: { column: 'person', attribute: 'address', editable: true },
            },
          ],
        },
        { key: 'homePhone', label: 'Telephone (home)', type: 'phone' },
        { key: 'cellPhone', label: 'Telephone (cell)', type: 'phone' },
        text('email', 'E-mail address'),
        area(
          'emergencyContact',
          'Name, address and telephone number of an adult we can contact in case of emergency (ex.: former foster parent, relative or family friend):',
        ),
        text('attorneyName', "Attorney's name"),
        { key: 'attorneyPhone', label: 'Telephone number', type: 'phone' },
        yesNo('ilAssessmentDone', 'Independent living assessment completed?', false),
        yesNo('lifeSkillsTrainingDone', 'Life Skills training completed?', false),
      ],
    },
    {
      key: 'education',
      label: 'Education',
      icon: 'local_library',
      fields: [
        radio('educationStatus', 'Educational status:', 'sila-education-status'),
        area('schoolNameAddress', 'School name and address:'),
        text('major', 'Major (or course of study):'),
        date('graduationOn', 'Expected graduation date:'),
        radio('degree', 'Degree pursuing:', 'sila-degree'),
        {
          ...text('degreeOther', 'Other degree'),
          visibleWhen: { field: 'degree', equals: 'other' },
        },
      ],
    },
    {
      key: 'arrangement',
      label: 'Employment and Arrangement',
      icon: 'work',
      fields: [
        radio('employmentStatus', 'Employment status:', 'sila-employment-status'),
        {
          key: 'hoursPerWeek',
          label: 'If employed, Hours per week?',
          type: 'number',
          min: 0,
          max: 168,
          visibleWhen: EMPLOYED,
        },
        {
          key: 'arrangement',
          label: 'Supervised Independent Living Arrangement:',
          type: 'multiselect',
          codeTable: 'sila-arrangement',
        },
        {
          ...text('arrangementOther', 'Other arrangement'),
          visibleWhen: { field: 'arrangement', includes: 'other' },
        },
        yesNo('yearRound', 'Is this a year round address?', false),
        {
          key: 'contribution',
          label: 'How will you contribute to the cost of the arrangement?',
          type: 'multiselect',
          codeTable: 'sila-contribution',
        },
      ],
    },
    {
      key: 'finances',
      label: 'Finances',
      icon: 'account_balance',
      fields: [
        yesNo('bankAccount', 'Do you have a bank account?', false),
        text('bankName', 'Name of bank:'),
        {
          key: 'accountTypes',
          label: 'Type(s) of account:',
          type: 'multiselect',
          codeTable: 'sila-account-type',
        },
        radio('outstandingBills', 'Do you have any outstanding bills?', 'sila-yes-no-not-sure'),
      ],
    },
    {
      key: 'signatures',
      label: 'Signatures',
      icon: 'edit',
      fields: [
        { key: 'applicantSignature', label: "Applicant's Signature", type: 'signature' },
        date('applicantSignedOn', 'Date'),
        { key: 'caseworkerSignature', label: "Case Worker's Signature", type: 'signature' },
        date('caseworkerSignedOn', 'Date'),
        { key: 'supervisorSignature', label: "Supervisor's Signature", type: 'signature' },
        date('supervisorSignedOn', 'Date'),
        say('programHeading', 'TO BE COMPLETED BY THE INDEPENDENT LIVING PROGRAM'),
        text('ilCoordinator', 'IL Coordinator'),
        date('applicationReceivedOn', 'Date application received'),
        date('interviewOn', 'Date of interview'),
      ],
    },
    {
      key: 'approval',
      label: 'Sign-off',
      icon: 'verified_user',
      approval: true,
      fields: [
        prefilled('workerName', 'Case Worker Name', 'user.name'),
        prefilled('supervisorName', 'Supervisor Name', 'case.supervisor'),
        { key: 'caseworkerComments', label: 'Case Worker Comments', type: 'textarea', maxLength: 4000 },
      ],
    },
  ],
};
