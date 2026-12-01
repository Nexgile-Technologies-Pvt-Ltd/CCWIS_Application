import type { FormDefinition } from '@ccwis/engine-forms';
import { prefilled } from './assessments-common.js';
import { say } from './assessments-screening.js';

/**
 * Increment 207 (docs/briefs/instruments/207.md B): the Transportation Plan for Attending School of
 * Origin from Out-of-Home Placement, in the reference wording (owner decision Q5). The approved best
 * interest determination "remain in the school of origin" suggests it (a follow-up fact).
 */

const LEA_TEXT =
  "The LEA is responsible for implementing the Transportation Plan that will be in place within five (5) school days of the LEA learning of the student's Best Interests Determination. In the interim, the CWA is responsible for implementing the student's interim transportation plan.";

const MODIFIABLE = { field: 'leaDetermination', equals: 'modifiable' } as const;

/** 207 B: the transportation plan (`transportation-plan-school-of-origin`). */
export const TRANSPORTATION_PLAN: FormDefinition = {
  key: 'assessment.transportation-plan-school-of-origin',
  version: 3,
  stepper: true,
  sections: [
    {
      key: 'student',
      label: 'Student',
      icon: 'school',
      fields: [
        {
          key: 'students',
          label: 'Student Name',
          type: 'grid',
          addLabel: 'Add student',
          minRows: 1,
          requiredMessage: 'Please select Student Name',
          columns: [
            {
              key: 'person',
              label: 'Student Name',
              type: 'select',
              optionsFrom: 'case.children',
              required: true,
              subject: true,
            },
            {
              key: 'dob',
              label: 'Student DOB',
              type: 'text',
              fillFrom: { column: 'person', attribute: 'dob' },
            },
            { key: 'schoolId', label: 'Student School ID', type: 'text', maxLength: 40 },
            {
              key: 'schoolName',
              label: 'Student School Name',
              type: 'text',
              maxLength: 200,
              fillFrom: { column: 'person', attribute: 'school', editable: true },
            },
            {
              key: 'grade',
              label: 'Current Grade',
              type: 'text',
              fillFrom: { column: 'person', attribute: 'grade' },
            },
          ],
        },
        {
          key: 'agency',
          label: 'Local child welfare agency',
          type: 'text',
          maxLength: 200,
          prefill: 'case.ldss',
        },
        say('leaText', 'Transportation plan', LEA_TEXT),
      ],
    },
    {
      key: 'lea',
      label: 'The LEA verifies that:',
      icon: 'directions_bus',
      fields: [
        {
          key: 'efforts',
          label:
            "1. The following efforts were taken to identify a no-cost or low-cost transportation service from the student's out-of-home placement to the school of origin (i.e., transportation provided by foster resource; use of existing bus routes, other public transportation) (check all that apply):",
          type: 'multiselect',
          codeTable: 'transport-lea-effort',
        },
        {
          key: 'effortsModification',
          label: 'The modification consists of:',
          type: 'textarea',
          maxLength: 2000,
        },
        {
          key: 'leaDetermination',
          label:
            '2. After reviewing possible low-cost and no-cost transportation options for the student, the LEA has determined (check the applicable option):',
          type: 'radio',
          codeTable: 'transport-lea-determination',
          required: true,
          requiredMessage: 'Please select what the LEA has determined',
        },
        {
          key: 'determinationModification',
          label: 'The modification consists of:',
          type: 'textarea',
          maxLength: 2000,
          visibleWhen: MODIFIABLE,
          requiredWhen: MODIFIABLE,
          requiredMessage: 'Please enter what the modification consists of',
        },
      ],
    },
    {
      key: 'plan',
      label: "Student's Transportation Plan",
      icon: 'directions_car',
      fields: [
        {
          key: 'transportationOption',
          label:
            '1. The most cost effective, appropriate transportation option for maintaining the student in the school of origin is:',
          type: 'textarea',
          maxLength: 2000,
          required: true,
          requiredMessage: 'Please enter the transportation option',
        },
        say(
          'costsText',
          '2. Additional costs',
          'Additional costs for this transportation will be covered according to previously agreed upon procedures set by the LEA and CWA in the Educational Stability Memorandum of Agreement.',
        ),
        {
          key: 'implementOn',
          label:
            '3. These transportation procedures will be implemented on (within five (5) school days of the LEA learning of the Best Interests Determination)',
          type: 'date',
          required: true,
          requiredMessage: 'Please select the date the procedures will be implemented',
        },
        {
          key: 'signers',
          label: 'Signatures',
          type: 'grid',
          addLabel: 'Add signer',
          columns: [
            { key: 'printedName', label: 'Printed Name', type: 'text', maxLength: 200, required: true },
            { key: 'title', label: 'Title', type: 'text', maxLength: 200 },
            { key: 'signedOn', label: 'Date', type: 'date' },
          ],
        },
        { key: 'cwaAuthorization', label: 'CWA Authorization', type: 'signature' },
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
        { key: 'caseworkerComments', label: 'Caseworker Comments', type: 'textarea', maxLength: 4000 },
        { key: 'recipientEmail', label: 'Recipient Email', type: 'text', maxLength: 200 },
      ],
    },
  ],
};
