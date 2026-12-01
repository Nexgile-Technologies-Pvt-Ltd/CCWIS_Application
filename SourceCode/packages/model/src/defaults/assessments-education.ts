import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { prefilled } from './assessments-common.js';
import { say } from './assessments-screening.js';

/**
 * Increment 207 (docs/briefs/instruments/207.md A): the Best Interest Determination for Educational
 * Placement, in the reference wording (owner decision Q5). LEA is the local education agency and
 * CWA the child welfare agency (generic names). On approval the outcome is recorded on the child's
 * Education record (the BID grid; `best-interest-determination` keys), and "remain in the school of
 * origin" suggests the transportation plan (a follow-up fact, `assessment-follow-up`).
 */

/** The checklist pairs: [consideration key, remaining (left), transferring (right)]. */
const CONSIDERATIONS: readonly (readonly [string, string, string])[] = [
  [
    'socialEmotional',
    "Social / emotional considerations — the student's social and emotional wellbeing will be negatively affected if transferred to a new school (considerations include age of the student, location of siblings, etc.)",
    "Social/emotional considerations - the student's social and emotional wellbeing will be positively affected or will not be substantially affected if transferred to the potential receiving school (considerations include age of the student, location of siblings, etc)",
  ],
  [
    'lengthOfStay',
    'Length of anticipated stay in an out-of-home placement location — in light of the anticipated short duration of the stay, the student would benefit from the continuity offered by remaining at the school of origin where meaningful relationships exist.',
    "Length of anticipated stay in an out-of-home placement location — the student's current living situation appears to be stable and unlikely to change suddenly, so the student will benefit from establishing new relationships with school peers in the potential receiving school.",
  ],
  [
    'continuity',
    'Continuity of instruction — the student has experienced frequent school changes or has attended the school of origin for an extended period of time, and would be best served by remaining at the school of origin (considerations include credits necessary for graduation and preparation for future instruction)',
    'Continuity of instruction — the student has not attended the school of origin for very long and will be best served at the potential receiving school (considerations include credits necessary for graduation and preparation for future instruction).',
  ],
  [
    'academic',
    "Academic performance — the transfer will significantly and adversely affect the student's academic performance.",
    "Academic performance — the transfer will not significantly and adversely affect the student's academic performance.",
  ],
  [
    'uniqueNeeds',
    "Unique educational needs or academic and extracurricular interests - the student's special educational needs (IEP or 504 Plan) or unique academic and extracurricular interests cannot be met at the potential receiving school.",
    "Unique educational needs or academic and extracurricular interests - the student's special educational needs (IEP or 504 Plan) or unique academic and extracurricular interests can be met at the potential receiving school.",
  ],
  [
    'safety',
    'Safety of the student - the school of origin is a safe environment for the student.',
    'Safety of the student — the new school will be a safer environment for the student.',
  ],
  [
    'transportation',
    'Transportation considerations — the advantages of remaining in the school of origin outweigh any potential disadvantages presented by the length of the commute.',
    "Transportation considerations - the length of the commute to the school of origin is excessive and may adversely affect the student's concentration, attitude, or readiness for school.",
  ],
];

const box = (key: string, label: string): FieldDefinition => ({ key, label, type: 'checkbox' });

/** 1L–7L ("remain…") and 1R–7R ("transfer…"), each column under its own heading. */
export const BID_REMAIN_ITEMS = CONSIDERATIONS.map(([k]) => `remain${k[0]!.toUpperCase()}${k.slice(1)}`);
export const BID_TRANSFER_ITEMS = CONSIDERATIONS.map(([k]) => `transfer${k[0]!.toUpperCase()}${k.slice(1)}`);

const PARTICIPANTS_TEXT =
  "In reaching the best interests determination, the CWA should make all reasonable efforts to include or consult individuals with knowledge of the student (student's attorney, parent, parent surrogate, and legal guardian) in addition to representatives of the LEA and any other person with information relevant to the best interests determination, including the student, if appropriate. The following individuals provided input in determining the school placement.";

const ENROLLMENT_NOTE =
  "If a change in enrollment is in the student's best interests, enrollment should take place immediately at the new school. To enroll the student in the new school, all that is needed is documentation showing that the student is in out-of-home placement, the address of the out-of-placement, proof of authorization to enroll the student in school, and identification of the person enrolling the student. All other educational records will be provided to the new school promptly and in accordance with state and federal law.";

/** A participant row's contact fields (the grid's columns, and the pre-filled first participant). */
const contact = (keys: { relationship: string; phone: string; email: string }): FieldDefinition[] => [
  {
    key: keys.relationship,
    label: 'Relationship',
    type: 'select',
    codeTable: 'bid-participant-relationship',
  },
  { key: keys.phone, label: 'Phone', type: 'phone' },
  { key: keys.email, label: 'Email ID', type: 'text', maxLength: 200 },
];

/** "Remain in the school of origin" (the determination) suggests the transportation plan. */
export const BID_FOLLOW_UP: DecisionTable = {
  key: 'assessment.bid-follow-up',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['remainInOrigin'],
  outputs: ['followUp'],
  rules: [
    { id: 'remain', when: [{ eq: true }], then: { followUp: 'transportation-plan-school-of-origin' } },
    { id: 'none', when: [{ any: true }], then: { followUp: 'none' } },
  ],
};

/** 207 A: Best Interest Determination for Educational Placement (`bid-educational-placement`). */
export const BEST_INTEREST: FormDefinition = {
  key: 'assessment.bid-educational-placement',
  version: 3,
  stepper: true,
  facts: { remainInOrigin: { anyOf: ['determination'], equals: 'remain' } },
  sections: [
    {
      key: 'student',
      label: 'Best Interest Determination for Educational Placement',
      icon: 'school',
      fields: [
        {
          key: 'students',
          label: "Student's Name",
          type: 'grid',
          addLabel: 'Add student',
          minRows: 1,
          requiredMessage: "Please select Student's Name",
          columns: [
            {
              key: 'person',
              label: "Student's Name",
              type: 'select',
              optionsFrom: 'case.children',
              required: true,
              subject: true,
            },
            { key: 'stateStudentId', label: 'State student identifier', type: 'text', maxLength: 40 },
            { key: 'dob', label: 'DOB', type: 'text', fillFrom: { column: 'person', attribute: 'dob' } },
            {
              key: 'currentSchool',
              label: 'Current School',
              type: 'text',
              maxLength: 200,
              fillFrom: { column: 'person', attribute: 'school', editable: true },
            },
            {
              key: 'grade',
              label: 'Grade',
              type: 'text',
              fillFrom: { column: 'person', attribute: 'grade' },
            },
            { key: 'previousSchool', label: 'Previous School', type: 'text', maxLength: 200 },
          ],
        },
        { key: 'meetingOn', label: 'Date of Best Interests Determination Meeting', type: 'date' },
      ],
    },
    {
      key: 'checklist',
      label: 'Best Interests Determination: A Checklist for Decision Making',
      icon: 'list',
      fields: [
        say('remainHeading', 'Remaining in the School of Origin Considerations'),
        ...CONSIDERATIONS.map(([, left], i) => box(BID_REMAIN_ITEMS[i]!, `${i + 1}. ${left}`)),
        say('transferHeading', 'Transferring to a New School Considerations'),
        ...CONSIDERATIONS.map(([, , right], i) => box(BID_TRANSFER_ITEMS[i]!, `${i + 1}. ${right}`)),
      ],
    },
    {
      key: 'documents',
      label: 'Documents',
      icon: 'attach_file',
      fields: [
        {
          key: 'documentList',
          label:
            "Attach all documents relevant to the student's best interests determination. Check any that apply",
          type: 'checklist',
          uploads: true,
          documents: [
            { key: 'report-cards', label: 'Report Cards / Progress Reports' },
            { key: 'iep-504', label: 'IEP Plan or 504 Plan' },
            { key: 'attendance', label: 'Attendance Data' },
            { key: 'achievement', label: 'Achievement Data' },
            { key: 'correspondence', label: 'Correspondence from individuals consulted' },
          ],
        },
        { key: 'otherDocuments', label: 'Others', type: 'text', maxLength: 500 },
      ],
    },
    {
      key: 'participants',
      label: 'Best Interests Determination Meeting Participants',
      icon: 'groups',
      fields: [
        say('participantsText', 'Meeting participants', PARTICIPANTS_TEXT),
        // The first participant: the parent or head of household, pre-filled (editable).
        {
          key: 'parentName',
          label: 'Parent / head of household',
          type: 'text',
          maxLength: 200,
          prefill: 'hoh.name',
        },
        ...contact({
          relationship: 'parentRelationship',
          phone: 'parentPhone',
          email: 'parentEmail',
        }).map((f) => (f.type === 'phone' ? { ...f, prefill: 'hoh.phone' } : f)),
        {
          key: 'participantRows',
          label: 'Other participants',
          type: 'grid',
          addLabel: '+ Add Participants',
          columns: [
            { key: 'first', label: 'First', type: 'text', maxLength: 100, required: true },
            { key: 'last', label: 'Last', type: 'text', maxLength: 100, required: true },
            ...contact({ relationship: 'relationship', phone: 'phone', email: 'email' }),
          ],
        },
      ],
    },
    {
      key: 'determination',
      label: 'Best Interests Determination',
      icon: 'check_circle',
      fields: [
        {
          key: 'determination',
          label: 'Best Interests Determination',
          type: 'radio',
          codeTable: 'bid-outcome',
          required: true,
          requiredMessage: 'Please select the Best Interests Determination',
        },
        {
          key: 'originSchool',
          label: 'School name',
          type: 'text',
          maxLength: 200,
          visibleWhen: { field: 'determination', equals: 'remain' },
          requiredWhen: { field: 'determination', equals: 'remain' },
          requiredMessage: 'Please enter the School name',
        },
        say('enrollmentNote', 'NOTE', ENROLLMENT_NOTE),
        {
          key: 'followUp',
          label: 'Suggested next step',
          type: 'decision',
          codeTable: 'assessment-follow-up',
          decision: { table: BID_FOLLOW_UP.key, output: 'followUp', manual: [] },
        },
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
        { key: 'caseworkerSignature', label: 'Case Worker Signature', type: 'signature' },
        { key: 'caseworkerSignedOn', label: 'Date', type: 'date' },
        { key: 'caseworkerComments', label: 'Caseworker Comments', type: 'textarea', maxLength: 4000 },
      ],
    },
  ],
};
