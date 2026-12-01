import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';

/**
 * Contact records beyond notes (increment 104; CJAMS Contacts sub-tabs Meeting, Resource Consult
 * Review and Visitation Log, fields from the CJAMS screen-to-column mapping C17–C37 and the
 * Intake/Contact rows). Each is a configured form filed against the case, so an agency changes the
 * fields without code. `case-persons` options are the people on the case, supplied per case.
 */

const PERSONS = 'case-persons';
const date = (key: string, label: string, required = false): FieldDefinition => ({
  key,
  label,
  type: 'date',
  required,
});
const text = (key: string, label: string, required = false): FieldDefinition => ({
  key,
  label,
  type: 'text',
  required,
  maxLength: 200,
});
const notes = (key: string, label: string, required = false): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  required,
  maxLength: 8000,
});

export const MEETING_FORM: FormDefinition = {
  key: 'contacts.meeting',
  version: 1,
  sections: [
    {
      key: 'meeting',
      label: 'Meeting',
      fields: [
        date('meetingDate', 'Date of the meeting', true),
        {
          key: 'completedByType',
          label: 'Report completed by',
          type: 'radio',
          codeTable: 'meeting-reporter-type',
          required: true,
        },
        // 2026-11-06 (record mockup): the name spans both columns of the form.
        { ...text('completedByName', 'Name of the person completing this report', true), width: 'full' },
        { key: 'members', label: 'Child or family members', type: 'multiselect', codeTable: PERSONS },
        {
          key: 'meetingType',
          label: 'Type of meeting',
          type: 'select',
          codeTable: 'meeting-type',
          required: true,
        },
        {
          key: 'status',
          label: 'Meeting status',
          type: 'radio',
          codeTable: 'meeting-status',
          required: true,
        },
        { key: 'participants', label: 'Participants on the case', type: 'multiselect', codeTable: PERSONS },
        notes('otherParticipants', 'Other participants (name, type, invited or attended, accepted)'),
        notes('comments', 'Additional comments'),
        { key: 'followUp', label: 'Follow-up meeting', type: 'radio', codeTable: 'yes-no', required: true },
        {
          ...date('followUpDate', 'Follow-up date', true),
          visibleWhen: { field: 'followUp', equals: 'yes' },
        },
        { key: 'decision', label: 'Meeting decision', type: 'radio', codeTable: 'meeting-decision' },
      ],
    },
  ],
};

export const CONSULT_REVIEW_FORM: FormDefinition = {
  key: 'contacts.consult-review',
  version: 1,
  sections: [
    {
      key: 'review',
      label: 'Resource consult review',
      fields: [
        text('name', 'Name', true),
        {
          key: 'userType',
          label: 'User type',
          type: 'select',
          codeTable: 'consult-user-type',
          required: true,
        },
        date('reviewDate', 'Review date', true),
        text('time', 'Time'),
        notes('notes', 'Meeting notes', true),
      ],
    },
  ],
};

export const VISITATION_LOG_FORM: FormDefinition = {
  key: 'contacts.visitation-log',
  version: 1,
  sections: [
    {
      key: 'visit',
      label: 'Visitation log',
      fields: [
        { key: 'client', label: 'Client', type: 'select', codeTable: PERSONS, required: true },
        date('visitDate', 'Visit date', true),
        { key: 'status', label: 'Visit status', type: 'select', codeTable: 'visit-status', required: true },
        { key: 'courtOrdered', label: 'Court ordered?', type: 'radio', codeTable: 'yes-no', required: true },
        { key: 'personsInvolved', label: 'Persons involved', type: 'multiselect', codeTable: PERSONS },
        text('collateral', 'Collateral visit participants'),
        text('otherParticipants', 'Other participants who are not on this case'),
        text('location', 'Location'),
        {
          key: 'supervision',
          label: 'Conditions',
          type: 'radio',
          codeTable: 'visit-supervision',
          required: true,
        },
        notes('supervisionComments', 'Supervision comments'),
        notes('comments', 'Comments'),
      ],
    },
  ],
};

/**
 * Increment 183 (ROH-25; CJAMS Social History tab, screen-to-column mapping rows 488-490): the three
 * required narratives of the case's social history. Each save is a new version; the latest is shown.
 *
 * v2 (increment 247; OOH-37, part B B11): one social history **per child**. The required `child`
 * (a person on the case) makes each child's latest version that child's current record; earlier
 * versions stay readable (+ HISTORY, Select Record). There is no approval step. The sections with an
 * icon are the tab's sub-sections (Necessitate Placement, Family History, Description of Child on
 * entry, Details); the three narrative labels are B11's word for word. Details holds three read-only
 * school grids that are not answers: the screen fills them from the child's Education records, one
 * row per record (`prefillRows`), each column's `prefill` naming the record attribute it shows
 * (`address` is the school address; an attribute the Education record does not hold shows as not
 * recorded).
 */
const school = (
  key: string,
  label: string,
  prefill: string,
  type: FieldDefinition['type'] = 'text',
  codeTable?: string,
): FieldDefinition => ({ key, label, type, prefill, readOnly: true, ...(codeTable ? { codeTable } : {}) });
const schoolGrid = (
  key: string,
  label: string,
  rows: string,
  columns: FieldDefinition[],
): FieldDefinition => ({
  key,
  label,
  type: 'grid',
  readOnly: true,
  prefillRows: rows,
  columns,
});

export const SOCIAL_HISTORY_FORM: FormDefinition = {
  key: 'casework.social-history',
  version: 2,
  sections: [
    {
      key: 'record',
      label: 'Child',
      fields: [{ key: 'child', label: 'Child', type: 'select', codeTable: PERSONS, required: true }],
    },
    {
      key: 'necessitate-placement',
      label: 'Necessitate Placement',
      icon: 'home',
      fields: [
        notes(
          'placement',
          'Describe What Happened to Necessitate Placement (include events, dates, persons involved, and effectiveness of prevention efforts.)',
          true,
        ),
      ],
    },
    {
      key: 'family-history',
      label: 'Family History',
      icon: 'groups',
      fields: [
        notes(
          'familyHistory',
          'Family History (include family relations, living arrangement history, previous agency contacts, past and current legal/court involvement, substance abuse and mental health history, educational and employment experience, etc.)',
          true,
        ),
      ],
    },
    {
      key: 'child-description',
      label: 'Description of Child on entry',
      icon: 'person',
      fields: [
        notes(
          'childDescription',
          'Description of child on entry (include physical description, distinguishing features, personality, positive attributes and strengths and limitations, likes/dislikes, special talents, limitations or behaviors towards placement, etc.)',
          true,
        ),
      ],
    },
    {
      key: 'details',
      label: 'Details',
      icon: 'school',
      fields: [
        schoolGrid(
          'schoolAtPlacement',
          'School Attended at Time of Placement',
          'child.education.at-placement',
          [
            school('typeOfClass', 'Type of Class', 'educationProgram', 'select', 'education-program'),
            school('address', 'Address', 'address'),
            school('telephone', 'Telephone Number', 'officePhone', 'phone'),
            school('schoolSetting', 'School Setting', 'schoolSetting', 'select', 'school-setting'),
            school('grade', 'Grade', 'currentGrade', 'select', 'education-level'),
            school('lastAttendedOn', 'Date Last attended', 'toOn', 'date'),
            school('exitOn', 'School Exit Date', 'toOn', 'date'),
          ],
        ),
        schoolGrid('schoolProgress', 'School Progress', 'child.education', [
          school('school', 'School Name', 'school'),
          school('entryOn', 'Entry Date', 'enrolledOn', 'date'),
          school('exitOn', 'Exit Date', 'toOn', 'date'),
          school(
            'behavioralProblems',
            'Behavioral Problems',
            'disciplinaryAction',
            'select',
            'disciplinary-action',
          ),
          school('quarterlyGrades', 'Quarterly Grades', 'quarterlyGrades'),
          school('schoolSchedule', 'School Schedule', 'schoolSchedule'),
        ]),
        schoolGrid('schoolHistory', 'School History', 'child.education', [
          school('school', 'School Name', 'school'),
          school('schoolAddress', 'School Address', 'address'),
          school('telephone', 'Telephone', 'officePhone', 'phone'),
          school('currentGrade', 'Current Grade', 'currentGrade', 'select', 'education-level'),
          school('entryOn', 'Entry Date', 'enrolledOn', 'date'),
          school('exitOn', 'Exit Date', 'toOn', 'date'),
          school('exitReason', 'Exit Reason', 'exitReason', 'select', 'school-exit-reason'),
        ]),
      ],
    },
  ],
};

/** Which form each kind of contact record uses (an agency adds kinds with their forms). */
export const CASE_RECORD_KINDS: DecisionTable = {
  key: 'case-records.kinds',
  // v2 (increment 183, ROH-25): the social history, a record kind of its own tab.
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['kind'],
  outputs: ['form', 'label'],
  rules: [
    { id: 'meeting', when: [{ eq: 'meeting' }], then: { form: 'contacts.meeting', label: 'Meeting' } },
    {
      id: 'consult-review',
      when: [{ eq: 'consult-review' }],
      then: { form: 'contacts.consult-review', label: 'Resource consult review' },
    },
    {
      id: 'visitation-log',
      when: [{ eq: 'visitation-log' }],
      then: { form: 'contacts.visitation-log', label: 'Visitation log' },
    },
    {
      id: 'social-history',
      when: [{ eq: 'social-history' }],
      then: { form: 'casework.social-history', label: 'Social history' },
    },
  ],
};

export const CASE_RECORD_RULES = [CASE_RECORD_KINDS] as const;
export const CASE_RECORD_FORMS = [
  MEETING_FORM,
  CONSULT_REVIEW_FORM,
  VISITATION_LOG_FORM,
  SOCIAL_HISTORY_FORM,
] as const;

const list = (key: string, label: string, values: [string, string][]) => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

/** CJAMS values where the mapping sheet gives them (statuses, decision, supervision); the rest are product defaults. */
export const CASE_RECORD_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  list('meeting-reporter-type', 'Report completed by', [
    ['facilitator', 'Facilitator'],
    ['caseworker', 'Caseworker'],
  ]),
  list('meeting-type', 'Type of meeting', [
    ['family-team', 'Family team meeting'],
    ['family-involvement', 'Family involvement meeting'],
    ['safety-planning', 'Safety planning meeting'],
    ['case-staffing', 'Case staffing'],
    ['multidisciplinary', 'Multidisciplinary team meeting'],
    ['other', 'Other'],
  ]),
  list('meeting-status', 'Meeting status', [
    ['scheduled', 'Scheduled'],
    ['completed', 'Completed'],
    ['rescheduled', 'Rescheduled'],
  ]),
  list('meeting-decision', 'Meeting decision', [
    ['accepted', 'Accepted'],
    ['rejected', 'Rejected'],
  ]),
  list('consult-user-type', 'Consult user type', [
    ['resource-consultant', 'Resource consultant'],
    ['supervisor', 'Supervisor'],
    ['caseworker', 'Caseworker'],
    ['other', 'Other'],
  ]),
  list('visit-status', 'Visit status', [
    ['completed', 'Completed'],
    ['cancelled', 'Cancelled'],
    ['no-show', 'No show'],
    ['rescheduled', 'Rescheduled'],
  ]),
  list('visit-supervision', 'Visit conditions', [
    ['supervised', 'Supervised'],
    ['unsupervised', 'Unsupervised'],
  ]),
];
