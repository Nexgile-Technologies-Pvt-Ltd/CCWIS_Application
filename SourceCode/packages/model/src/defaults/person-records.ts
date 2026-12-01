import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { LIVING_ARRANGEMENT_VALUES } from './person-profile.js';

/** Options that are the people related to the person, not a code table (increment 149). */
export const RELATED_PERSONS = '@related-persons';

/**
 * Person profile tabs kept as configured records (increment 115; CJAMS person profile tabs Living
 * Arrangement, Employment, Military, Life Skills and NYTD; fields from the CJAMS screen-to-column
 * mapping P150–P215 and P524–P560). Each is a form filed against the person, so an agency changes
 * the fields without code. Values the sources do not list are product defaults an agency replaces.
 */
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
const notes = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  maxLength: 4000,
});
const pick = (key: string, label: string, codeTable: string, required = false): FieldDefinition => ({
  key,
  label,
  type: 'select',
  codeTable,
  required,
});
const nytd = (key: string, label: string, codeTable = 'nytd-answer'): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable,
});

/**
 * Increment 149 (CJAMS Living Arrangement, video 1 f0918): Living Arrangement*, Start Date*, End
 * Date, "Living Arrangement prior to Placement", Primary and Secondary Caregiver (people related to
 * this person: the `@related-persons` list the API fills in) and the description.
 */
export const PERSON_LIVING_ARRANGEMENT_FORM: FormDefinition = {
  key: 'person.living-arrangement',
  version: 2,
  sections: [
    {
      key: 'arrangement',
      label: 'Living arrangement',
      fields: [
        pick('type', 'Living arrangement type', 'person-living-arrangement', true),
        date('startOn', 'Start date', true),
        date('endOn', 'End date'),
        { key: 'priorToPlacement', label: 'Living arrangement prior to placement', type: 'checkbox' },
        pick('primaryCaregiver', 'Primary caregiver', RELATED_PERSONS),
        pick('secondaryCaregiver', 'Secondary caregiver', RELATED_PERSONS),
        notes('description', 'Living arrangement description'),
      ],
    },
  ],
};

export const PERSON_EMPLOYMENT_FORM: FormDefinition = {
  key: 'person.employment',
  version: 1,
  sections: [
    {
      key: 'employment',
      label: 'Employment',
      fields: [
        text('employer', 'Employer', true),
        text('position', 'Position or title'),
        pick('hours', 'Part time or full time', 'employment-hours'),
        date('startOn', 'Start date', true),
        date('endOn', 'End date'),
        { key: 'hoursPerMonth', label: 'Working hours a month', type: 'number', min: 0, max: 744 },
        pick('payPeriod', 'Pay period', 'income-frequency'),
        text('income', 'Income per pay period'),
        text('workPhone', 'Work phone'),
        text('supervisor', 'Supervisor name'),
        notes('duties', 'Duties'),
        notes('careerGoals', 'Career goals'),
      ],
    },
  ],
};

export const PERSON_MILITARY_FORM: FormDefinition = {
  key: 'person.military',
  version: 1,
  sections: [
    {
      key: 'service',
      label: 'Service information',
      fields: [
        pick('branch', 'Branch', 'military-branch', true),
        text('serviceId', 'Service ID', true),
        text('dutyStation', 'Duty station'),
        pick('status', 'Service status', 'military-service-status'),
        date('startOn', 'Start date'),
        date('dischargedOn', 'Discharge date'),
      ],
    },
    {
      key: 'contacts',
      label: 'Family advocacy and superior',
      fields: [
        text('advocateName', 'Family advocacy contact name'),
        text('advocatePhone', 'Family advocacy phone'),
        text('superiorName', 'Superior name'),
        text('superiorPhone', 'Superior phone'),
        notes('superiorAddress', 'Superior address'),
      ],
    },
  ],
};

export const PERSON_LIFE_SKILLS_FORM: FormDefinition = {
  key: 'person.life-skills',
  version: 1,
  sections: [
    {
      key: 'assessment',
      label: 'Life skills assessment',
      fields: [
        date('assessedOn', 'Assessment date', true),
        pick('type', 'Assessment type', 'life-skills-assessment-type', true),
        text('documentLocation', 'Document location'),
        notes('summary', 'Summary'),
      ],
    },
  ],
};

/**
 * NYTD outcomes survey (45 CFR 1356.83; CJAMS NYTD tab). v2 (increment 159): the outcome elements
 * the CJAMS tab did not ask, 1356.83(g)(42)–(44) and (g)(56)–(58), so the survey feeds the extract.
 */
export const PERSON_NYTD_FORM: FormDefinition = {
  key: 'person.nytd',
  version: 2,
  sections: [
    {
      key: 'survey',
      label: 'NYTD survey',
      fields: [
        date('surveyedOn', 'Survey date', true),
        pick('reportingStatus', 'Outcomes reporting status', 'nytd-reporting-status', true),
        nytd('employedFullTime', 'Currently are you employed full-time?'),
        nytd('employedPartTime', 'Currently are you employed part-time?'),
        nytd(
          'jobTraining',
          'In the past year, did you complete an apprenticeship, internship, or other on-the-job training, either paid or unpaid?',
        ),
        nytd(
          'socialSecurity',
          'Currently are you receiving social security payments (SSI, SSDI or dependents payments)?',
        ),
        nytd(
          'educationalAid',
          'Currently are you using a scholarship, grant, stipend, student loan, voucher or other educational financial aid?',
        ),
        nytd(
          'publicFinancialAssistance',
          'Currently are you receiving ongoing welfare payments from the government to support your basic needs?',
        ),
        nytd('publicFoodAssistance', 'Currently are you receiving public food assistance?'),
        nytd(
          'publicHousingAssistance',
          'Currently are you receiving any sort of housing assistance from the government?',
        ),
        nytd(
          'otherSupport',
          'Currently are you receiving any periodic or significant financial support from another source, excluding paid employment?',
        ),
        pick(
          'highestDegree',
          'What is the highest educational degree or certification that you have received?',
          'nytd-degree',
        ),
        nytd(
          'enrolled',
          'Currently are you enrolled in and attending high school, GED classes, post-high school vocational training, or college?',
        ),
        nytd(
          'connectedAdult',
          'Currently is there at least one adult in your life, other than your caseworker, to whom you can go for advice or emotional support?',
        ),
        nytd('homeless', 'In the past two years, were you homeless at any time?'),
        nytd(
          'substanceReferral',
          'In the past two years, did you refer yourself, or have someone else refer you, for an alcohol or drug abuse assessment or counseling?',
        ),
        nytd(
          'incarcerated',
          'In the past two years, were you confined in a jail, prison, correctional facility, or juvenile or community detention facility, in connection with allegedly committing a crime?',
        ),
        nytd(
          'children',
          'In the past two years, did you give birth to or father any children that were born?',
        ),
        nytd(
          'marriedAtBirth',
          'If yes, were you married to the child’s other parent at the time each child was born?',
          'nytd-answer-na',
        ),
        nytd('medicaid', 'Currently are you on Medicaid?', 'nytd-answer-dk'),
        nytd(
          'otherInsurance',
          'Currently do you have health insurance, other than Medicaid?',
          'nytd-answer-dk',
        ),
        nytd(
          'insuranceMedical',
          'Does your health insurance include coverage for medical services?',
          'nytd-answer-dk-na',
        ),
        nytd(
          'insuranceMentalHealth',
          'Does your health insurance include coverage for mental health services?',
          'nytd-answer-dk-na',
        ),
        nytd(
          'insurancePrescription',
          'Does your health insurance include coverage for prescription drugs?',
          'nytd-answer-dk-na',
        ),
      ],
    },
  ],
};

/** Which form each person record kind uses, and its profile tab (an agency adds kinds with their forms). */
export const PERSON_RECORD_KINDS: DecisionTable = {
  key: 'person-records.kinds',
  // v2 (increment 155): the Education tab's Accomplishments and Academic Test Info panels.
  // v3 (increment 159): independent living services on the NYTD tab (45 CFR 1356.81(a)).
  // v4 (video 10 validation, C-2.9 "Military (adults)"): `minAge`, the youngest age a kind is
  // recorded for (0 = any age); the profile tab says so and the API refuses a younger person.
  version: 4,
  hitPolicy: 'UNIQUE',
  inputs: ['kind'],
  outputs: ['form', 'label', 'minAge'],
  rules: (
    [
      ['living-arrangement', 'person.living-arrangement', 'Living arrangement', 0],
      ['employment', 'person.employment', 'Employment', 0],
      ['military', 'person.military', 'Military service', 18],
      ['life-skills', 'person.life-skills', 'Life skills assessment', 0],
      ['nytd', 'person.nytd', 'NYTD survey', 0],
      ['nytd-service', 'person.nytd-service', 'Independent living services', 0],
      ['education-accomplishment', 'person.education-accomplishment', 'Accomplishments', 0],
      ['education-academic-test', 'person.education-academic-test', 'Academic test info', 0],
    ] as const
  ).map(([kind, form, label, minAge]) => ({
    id: kind,
    when: [{ eq: kind }],
    then: { form, label, minAge },
  })),
};

export const PERSON_RECORD_RULES = [PERSON_RECORD_KINDS] as const;
export const PERSON_RECORD_FORMS = [
  PERSON_LIVING_ARRANGEMENT_FORM,
  PERSON_EMPLOYMENT_FORM,
  PERSON_MILITARY_FORM,
  PERSON_LIFE_SKILLS_FORM,
  PERSON_NYTD_FORM,
] as const;

const list = (key: string, label: string, values: [string, string][]) => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});
const answers = (extra: [string, string][]) =>
  [['yes', 'Yes'], ['no', 'No'], ['declined', 'Decline to answer'], ...extra] as [string, string][];

export const PERSON_RECORD_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  // Increment 149: the CJAMS Living Arrangement* list as the video shows it (video 1 f0915–f0918).
  // The earlier mapping-sheet values are retired; stored answers keep their keys.
  list('person-living-arrangement', 'Living arrangement', LIVING_ARRANGEMENT_VALUES),
  list('employment-hours', 'Part time or full time', [
    ['full-time', 'Full time'],
    ['part-time', 'Part time'],
  ]),
  list('military-branch', 'Military branch', [
    ['army', 'Army'],
    ['navy', 'Navy'],
    ['air-force', 'Air Force'],
    ['marine-corps', 'Marine Corps'],
    ['coast-guard', 'Coast Guard'],
    ['space-force', 'Space Force'],
    ['national-guard', 'National Guard'],
  ]),
  list('military-service-status', 'Military service status', [
    ['active', 'Active duty'],
    ['reserve', 'Reserve'],
    ['veteran', 'Veteran'],
    ['retired', 'Retired'],
    ['discharged', 'Discharged'],
  ]),
  list('life-skills-assessment-type', 'Life skills assessment type', [
    ['casey', 'Casey Life Skills Assessment'],
    // Video 10 validation (C-2.11 "one of three", decision Q7): the agency names its third outside
    // assessment in Admin (code tables); a generic placeholder label until then.
    ['agency-defined', 'Agency-defined assessment (rename in Admin)'],
    ['other', 'Other'],
  ]),
  // NYTD outcomes reporting status (45 CFR 1356.83(g) element 34).
  list('nytd-reporting-status', 'NYTD outcomes reporting status', [
    ['participated', 'Youth participated'],
    ['declined', 'Youth declined'],
    ['parent-declined', 'Parent declined'],
    ['incapacitated', 'Youth incapacitated'],
    ['incarcerated', 'Youth incarcerated'],
    ['runaway', 'Youth runaway or missing'],
    ['not-located', 'Unable to locate youth'],
    ['deceased', 'Youth deceased'],
  ]),
  list('nytd-answer', 'NYTD answer', answers([])),
  list('nytd-answer-na', 'NYTD answer (with not applicable)', answers([['na', 'Not applicable']])),
  list('nytd-answer-dk', 'NYTD answer (with don’t know)', answers([['dont-know', 'Don’t know']])),
  list('nytd-degree', 'Highest degree or certification', [
    ['hs-ged', 'High school diploma or GED'],
    ['vocational-certificate', 'Vocational certificate'],
    ['vocational-license', 'Vocational license'],
    ['associate', 'Associate’s degree'],
    ['bachelor', 'Bachelor’s degree'],
    ['higher', 'Higher degree (masters or doctorate)'],
    ['none', 'None of the above'],
    ['declined', 'Decline to answer'],
  ]),
];
