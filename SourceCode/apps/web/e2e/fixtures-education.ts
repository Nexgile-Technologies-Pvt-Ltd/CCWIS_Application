/** Increment 155 (CJAMS person Education tab): synthetic school directory, record and lists. */
export const SCHOOL_DIRECTORY = [
  {
    key: 'syn-maple-elementary',
    name: 'SYN Maple Elementary School',
    line1: '101 Synthetic Avenue',
    line2: '',
    city: 'Synthville',
    state: 'MN',
    county: 'hennepin',
    postalCode: '55401',
    phone: '(555) 010-0101',
  },
  {
    key: 'syn-cedar-middle',
    name: 'SYN Cedar Middle School',
    line1: '202 Sample Street',
    line2: '',
    city: 'Synthville',
    state: 'MN',
    county: 'hennepin',
    postalCode: '55402',
    phone: '(555) 010-0202',
  },
];

const STAMP = { updatedBy: 'u1', updatedByName: 'SYN Worker', updatedOn: '2026-10-01T10:00:00.000Z' };

/** One saved education record: the BID, alert and attendance rows saved with it. */
export const EDUCATION_RECORD = {
  school: 'SYN Maple Elementary School',
  schoolCode: 'syn-maple-elementary',
  enrolledOn: '2025-09-01',
  fromOn: '2025-09-01',
  level: 'grade-2',
  currentGrade: 'grade-3',
  enrollment: 'elementary',
  specialEducation: 'no',
  noNewEnrollment: false,
  daysAbsent: 2,
  absenceStatus: 'excused',
  officePhone: '(555) 010-0101',
  addressLine1: '101 Synthetic Avenue',
  city: 'Synthville',
  state: 'MN',
  county: 'hennepin',
  postalCode: '55401',
  iep: false,
  plan504: false,
  bestInterest: [
    {
      id: 'b1',
      placementOn: '2025-08-20',
      placementInfo: 'SYN foster home',
      determination: 'remain',
      meetingOn: '2025-08-25',
      ...STAMP,
    },
  ],
  alerts: [{ id: 'a1', actionType: 'attendance', startOn: '2025-10-01', endOn: null, ...STAMP }],
  attendanceHistory: [{ id: 'h1', startOn: '2025-09-01', endOn: null, exitReason: null, ...STAMP }],
};

const v = (key: string, label: string) => ({ key, label });
export const EDUCATION_CODES: Record<string, { key: string; label: string }[]> = {
  'education-level': [v('grade-1', 'Grade 1'), v('grade-2', 'Grade 2'), v('grade-3', 'Grade 3')],
  'school-enrollment': [v('elementary', 'Elementary'), v('secondary', 'Secondary')],
  'education-enrollment-delay': [v('none', 'No delay')],
  'education-program': [v('general', 'General education')],
  'school-setting': [v('public', 'Public school')],
  'educational-transportation': [v('school-bus', 'School bus')],
  'school-exit-reason': [v('transferred', 'Transferred to another school')],
  'disciplinary-action': [v('none', 'None')],
  'school-absence-status': [v('received', 'Received'), v('verified', 'Verified'), v('excused', 'Excused')],
  'best-interest-determination': [v('remain', 'Remain in the school of origin')],
  'education-alert-type': [v('attendance', 'Attendance concern')],
  'us-state': [v('MN', 'Minnesota')],
  county: [v('hennepin', 'Hennepin'), v('ramsey', 'Ramsey')],
};

const form = (key: string, fields: object[]) => ({
  version: 1,
  definition: { key, version: 1, sections: [{ key: 's', label: 'Details', fields }] },
});
export const EDUCATION_MOCKS: Record<string, unknown> = {
  '/person/school-directory': SCHOOL_DIRECTORY,
  '/work/forms/person.education-accomplishment': form('person.education-accomplishment', [
    { key: 'accomplishment', label: 'Accomplishment', type: 'text', required: true, maxLength: 200 },
    { key: 'achievedOn', label: 'Accomplishment date', type: 'date' },
  ]),
  '/work/forms/person.education-academic-test': form('person.education-academic-test', [
    { key: 'testName', label: 'Test name', type: 'text', required: true, maxLength: 200 },
    { key: 'score', label: 'Score', type: 'text', maxLength: 200 },
  ]),
};
export const EDUCATION_KINDS = [
  { kind: 'education-accomplishment', form: 'person.education-accomplishment', label: 'Accomplishments' },
  { kind: 'education-academic-test', form: 'person.education-academic-test', label: 'Academic test info' },
];
