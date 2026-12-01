import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';

/**
 * The CJAMS person Education tab (increment 155; video 1 f0094–f0106, video 3 f0086–f0093): the
 * lists behind the Education Details dropdowns, the school directory, and the Accomplishments and
 * Academic Test Info records. The videos never open these dropdowns, so every list except the
 * absence radio (Received / Verified / Excused) is a product default an agency replaces (open
 * questions in the increment 155 brief). Highest Grade Completed and Current Grade use the
 * `education-level` list (Grade 1 … Grade 12), School Enrollment Type the `school-enrollment` list.
 */
type Values = readonly { key: string; label: string }[];
const list = (key: string, label: string, values: [string, string][]) => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })) as Values,
});

/**
 * The school directory (CJAMS "School name*" type-ahead over the state list, video 3 f0087–f0089):
 * synthetic schools only. The `school` code table is the list; `person.school-directory` holds each
 * school's address and main office number, filled into the form when the school is chosen. An agency
 * loads its state's directory into both (open question: the real directory and its feed).
 */
const SCHOOLS: readonly {
  key: string;
  name: string;
  line1: string;
  city: string;
  county: string;
  postalCode: string;
  phone: string;
}[] = [
  {
    key: 'syn-maple-elementary',
    name: 'SYN Maple Elementary School',
    line1: '101 Synthetic Avenue',
    city: 'Synthville',
    county: 'hennepin',
    postalCode: '55401',
    phone: '(555) 010-0101',
  },
  {
    key: 'syn-cedar-middle',
    name: 'SYN Cedar Middle School',
    line1: '202 Sample Street',
    city: 'Synthville',
    county: 'hennepin',
    postalCode: '55402',
    phone: '(555) 010-0202',
  },
  {
    key: 'syn-birch-high',
    name: 'SYN Birch High School',
    line1: '303 Example Road',
    city: 'Testburg',
    county: 'ramsey',
    postalCode: '55101',
    phone: '(555) 010-0303',
  },
  {
    key: 'syn-river-academy',
    name: 'SYN River Learning Academy',
    line1: '404 Placeholder Lane',
    city: 'Testburg',
    county: 'ramsey',
    postalCode: '55102',
    phone: '(555) 010-0404',
  },
];

export const SCHOOL_DIRECTORY: DecisionTable = {
  key: 'person.school-directory',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['school'],
  outputs: ['line1', 'line2', 'city', 'state', 'county', 'postalCode', 'phone'],
  rules: SCHOOLS.map((s) => ({
    id: s.key,
    when: [{ eq: s.key }],
    then: {
      line1: s.line1,
      line2: '',
      city: s.city,
      state: 'MN',
      county: s.county,
      postalCode: s.postalCode,
      phone: s.phone,
    },
  })),
};

export const PERSON_EDUCATION_CODE_TABLES = [
  list(
    'school',
    'School',
    SCHOOLS.map((s) => [s.key, s.name]),
  ),
  list('education-enrollment-delay', 'Delay in enrollment', [
    ['none', 'No delay'],
    ['records', 'Waiting for school records'],
    ['immunization', 'Waiting for immunization records'],
    ['best-interest', 'Best interest determination pending'],
    ['placement-change', 'Placement change'],
    ['other', 'Other'],
  ]),
  list('education-program', 'Education program', [
    ['general', 'General education'],
    ['special', 'Special education'],
    ['gifted', 'Gifted and talented'],
    ['alternative', 'Alternative education'],
    ['career-technical', 'Career and technical education'],
    ['english-learner', 'English learner program'],
    ['ged', 'GED program'],
    ['home-hospital', 'Home and hospital teaching'],
    ['other', 'Other'],
  ]),
  list('school-setting', 'School setting', [
    ['public', 'Public school'],
    ['charter', 'Charter school'],
    ['private', 'Private school'],
    ['nonpublic-special', 'Nonpublic special education school'],
    ['residential', 'Residential treatment school'],
    ['home-school', 'Home school'],
    ['virtual', 'Virtual school'],
    ['detention', 'Detention facility school'],
    ['other', 'Other'],
  ]),
  list('educational-transportation', 'Educational transportation', [
    ['school-bus', 'School bus'],
    ['public-transit', 'Public transportation'],
    ['caregiver', 'Caregiver drives'],
    ['agency', 'Agency arranged'],
    ['walks', 'Walks'],
    ['drives-self', 'Drives self'],
    ['other', 'Other'],
  ]),
  list('school-exit-reason', 'School exit reason', [
    ['graduated', 'Graduated'],
    ['transferred', 'Transferred to another school'],
    ['placement-change', 'Placement change'],
    ['moved', 'Moved out of the district'],
    ['completed-ged', 'Completed a GED'],
    ['dropped-out', 'Dropped out'],
    ['expelled', 'Expelled'],
    ['other', 'Other'],
  ]),
  list('disciplinary-action', 'Disciplinary action', [
    ['none', 'None'],
    ['detention', 'Detention'],
    ['in-school-suspension', 'In-school suspension'],
    ['out-of-school-suspension', 'Out-of-school suspension'],
    ['expulsion', 'Expulsion'],
    ['other', 'Other'],
  ]),
  // CJAMS radios under "Number Of Days Absence" (video 1 f0095; video 3 f0089).
  list('school-absence-status', 'Absence status', [
    ['received', 'Received'],
    ['verified', 'Verified'],
    ['excused', 'Excused'],
  ]),
  // CJAMS "Special Education?*" Yes / No (video 1 f0103).
  list('special-education', 'Special education', [
    ['yes', 'Yes'],
    ['no', 'No'],
  ]),
  list('best-interest-determination', 'Best interest determination', [
    ['remain', 'Remain in the school of origin'],
    ['transfer', 'Enroll in a new school'],
  ]),
  list('education-alert-type', 'Education alert action type', [
    ['attendance', 'Attendance concern'],
    ['suspension', 'Suspension'],
    ['expulsion', 'Expulsion'],
    ['school-change', 'Change of school'],
    ['grades', 'Academic performance concern'],
    ['other', 'Other'],
  ]),
];

const text = (key: string, label: string, required = false): FieldDefinition => ({
  key,
  label,
  type: 'text',
  required,
  maxLength: 200,
});
const date = (key: string, label: string, required = false): FieldDefinition => ({
  key,
  label,
  type: 'date',
  required,
});

/**
 * CJAMS Accomplishments and Academic Test Info panels (video 1 f0094; video 3 f0086). The videos
 * never open them; the fields are the frozen specification's "Accomplishments and tests" section
 * (person-education), kept as configured forms so an agency changes them without code.
 */
export const PERSON_ACCOMPLISHMENT_FORM: FormDefinition = {
  key: 'person.education-accomplishment',
  version: 1,
  sections: [
    {
      key: 'accomplishment',
      label: 'Accomplishment',
      fields: [
        text('accomplishment', 'Accomplishment', true),
        date('achievedOn', 'Accomplishment date'),
        { key: 'diplomaOrGed', label: 'Diploma or GED earned', type: 'checkbox' },
      ],
    },
  ],
};

export const PERSON_ACADEMIC_TEST_FORM: FormDefinition = {
  key: 'person.education-academic-test',
  version: 1,
  sections: [
    {
      key: 'test',
      label: 'Academic test',
      fields: [text('testName', 'Test name', true), date('testedOn', 'Test date'), text('score', 'Score')],
    },
  ],
};

export const PERSON_EDUCATION_RULES = [SCHOOL_DIRECTORY] as const;
export const PERSON_EDUCATION_FORMS = [PERSON_ACCOMPLISHMENT_FORM, PERSON_ACADEMIC_TEST_FORM] as const;
