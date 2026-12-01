import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { ADDRESS_TYPE_VALUES } from './person-profile.js';
import { HEALTH_SUBSECTION_RECORD_TYPES } from './person-health.js';

/**
 * Person profile code tables (data model §2.3; increment 10). Race and ethnicity carry AFCARS and
 * NCANDS mappings as placeholders until the federal mapping review (P5-Q7). Languages are a short
 * starter list; agencies add their own.
 */
const v = (key: string, label: string, afcars?: string) => ({
  key,
  label,
  ...(afcars ? { federalMapping: { afcars, ncands: afcars } } : {}),
});

/**
 * Sealed records (decisions Q29-2 and Q29-4; increment 29). birth-parent-link: 'hide' keeps a birth
 * parent searchable but leaves the sealed child out of their relationships; 'show' lists it to users
 * holding casework.sealed.read only.
 */
export const SEALED_RECORDS: DecisionTable = {
  key: 'person.sealed-records',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [{ id: 'birth-parent-link', when: [{ eq: 'birth-parent-link' }], then: { value: 'hide' } }],
};
export const PERSON_RULES = [SEALED_RECORDS] as const;

/**
 * Increment 230 (OOH-D-46): labels of a hospitalization health record's structured details
 * (`health_record.details.hospitalization`), in the order of the Health › Hospitalization grid
 * (ER visit, admission, hospital, type, overstay, discharge) and then the view's other fields. The
 * API builds the record's description from them; coded values take their code table's label
 * (`hospitalization-type`, `hospitalization-reason`, `overstay-reason`).
 */
export const HOSPITALIZATION_DETAIL_LABELS = {
  erVisitOn: 'ER visit date',
  admittedOn: 'Admission date',
  hospitalName: 'Hospital name',
  hospitalizationType: 'Type of hospitalization',
  overstay: 'Overstay',
  dischargedOn: 'Discharge date',
  reason: 'Reason for hospitalization',
  overstayStartOn: 'Overstay start date',
  overstayReason: 'Reason for overstay',
} as const;
export type HospitalizationDetailField = keyof typeof HOSPITALIZATION_DETAIL_LABELS;

export const PERSON_CODE_TABLES: readonly CodeTableDefault[] = [
  // AFCARS 1355.44(b)(10)–(b)(12), (b)(15)–(b)(16) (increment 36); federal wording in reporting.afcars-mapping.
  {
    key: 'afcars-condition',
    label: 'Category of a diagnosed condition',
    values: [
      // Increment 242 (B4): the removal form's disability band labels and order, word for word from the
      // walkthrough video. The keys (and so the AFCARS mapping in reporting.afcars-mapping) are unchanged.
      v('adhd', 'ADHD'),
      v('autism', 'Autism Spectrum Disorder'),
      v('developmental-delay', 'Developmental Delay'),
      v('developmental-disability', 'Developmental Disability'),
      v('hearing', 'Hearing Impairment and Deafness'),
      v('intellectual-disability', 'Intellectual Disability'),
      v('mental-emotional', 'Mental/Emotions Disorder'),
      v('orthopedic', 'Orthopedic Impairment or Other Physical Condition'),
      v('other', 'Other Diagnosed Condition'),
      v('serious-mental', 'Serious Mental Disorders'),
      v('visual', 'Visual Impairment and Blindness'),
    ],
  },
  {
    key: 'school-enrollment',
    label: 'School enrollment',
    values: [
      v('elementary', 'Elementary'),
      v('secondary', 'Secondary'),
      v('post-secondary', 'Post-secondary education or training'),
      v('college', 'College'),
      v('not-school-age', 'Not school-age'),
      v('not-enrolled', 'Not enrolled'),
    ],
  },
  {
    key: 'education-level',
    label: 'Educational level',
    values: [
      v('not-school-age', 'Not school-age'),
      v('grade-k', 'Kindergarten'),
      v('grade-1', 'Grade 1'),
      v('grade-2', 'Grade 2'),
      v('grade-3', 'Grade 3'),
      v('grade-4', 'Grade 4'),
      v('grade-5', 'Grade 5'),
      v('grade-6', 'Grade 6'),
      v('grade-7', 'Grade 7'),
      v('grade-8', 'Grade 8'),
      v('grade-9', 'Grade 9'),
      v('grade-10', 'Grade 10'),
      v('grade-11', 'Grade 11'),
      v('grade-12', 'Grade 12'),
      v('ged', 'GED or other high school equivalent'),
      v('post-secondary', 'Post-secondary education or training'),
      v('college', 'College (at least one semester)'),
    ],
  },
  {
    key: 'prior-permanency',
    label: 'Prior adoption or guardianship',
    values: [v('yes', 'Yes'), v('no', 'No'), v('abandoned', 'Not known: the child was abandoned')],
  },
  // Q31-3 (increment 55): the one sex code table for every screen. AFCARS takes male or female;
  // other values are reported as missing.
  {
    key: 'sex',
    label: 'Sex',
    // Increment 149 (CJAMS Gender*, video 1 f0211): the five CJAMS values. "Unknown" (u) is retired;
    // stored values stay readable and are kept until the profile is saved again.
    values: [
      v('f', 'Female'),
      v('m', 'Male'),
      v('other', 'Other'),
      v('transgender-female', 'Transgender - identifies as female'),
      v('transgender-male', 'Transgender - identifies as male'),
    ],
  },
  {
    key: 'race',
    label: 'Race',
    values: [
      v('american-indian-alaska-native', 'American Indian or Alaska Native', 'american-indian-alaska-native'),
      v('asian', 'Asian', 'asian'),
      v('black', 'Black or African American', 'black'),
      v(
        'native-hawaiian-pacific-islander',
        'Native Hawaiian or Other Pacific Islander',
        'native-hawaiian-pacific-islander',
      ),
      v('white', 'White', 'white'),
      v('unable-to-determine', 'Unable to determine', 'unable-to-determine'),
      v('declined', 'Declined to answer', 'declined'),
    ],
  },
  {
    key: 'ethnicity',
    label: 'Hispanic or Latino ethnicity',
    // Increment 149 (CJAMS Ethnicity*, video 1 f0226): Abandoned, Declined, Hispanic or Latino, Not
    // Hispanic or Latino, Unknown. "Unable to determine" is retired (stored values stay readable).
    values: [
      v('abandoned', 'Abandoned', 'abandoned'),
      v('declined', 'Declined', 'declined'),
      v('hispanic', 'Hispanic or Latino', 'yes'),
      v('not-hispanic', 'Not Hispanic or Latino', 'no'),
      v('unknown', 'Unknown', 'unknown'),
    ],
  },
  {
    key: 'language',
    label: 'Language',
    values: [
      v('english', 'English'),
      v('spanish', 'Spanish'),
      v('somali', 'Somali'),
      v('hmong', 'Hmong'),
      v('vietnamese', 'Vietnamese'),
      v('arabic', 'Arabic'),
      v('asl', 'American Sign Language'),
      v('other', 'Other'),
    ],
  },
  {
    key: 'person-name-type',
    label: 'Other name type',
    values: [
      v('alias', 'Alias'),
      v('maiden', 'Maiden name'),
      v('aka', 'Also known as'),
      v('previous-legal', 'Previous legal name'),
    ],
  },
  {
    key: 'identifier-type',
    label: 'Identifier',
    values: [
      v('ssn', 'Social Security number'),
      v('medicaid', 'Medicaid number'),
      v('state-id', 'State ID or driver licence'),
      v('tribal-enrolment', 'Tribal enrolment number'),
      v('school-id', 'School student ID'),
      // Video 1 f0010 (Find Individual): the other identifiers CJAMS searches by (generic names).
      v('fein', 'Federal employer identification number (FEIN)'),
      v('complaint-number', 'Complaint number'),
      v('petition-folder-id', 'Petition or folder ID'),
      v('legacy-number', 'Old (legacy) number'),
    ],
  },
  {
    key: 'address-type',
    label: 'Address type',
    // Increment 149: the CJAMS list (person-profile.ts). Placement and School are retired.
    values: ADDRESS_TYPE_VALUES,
  },
  {
    key: 'contact-method-type',
    label: 'Contact method',
    values: [
      v('mobile', 'Cell'),
      v('home-phone', 'Home phone'),
      v('work-phone', 'Work phone'),
      v('email', 'Email'),
    ],
  },
  {
    key: 'health-record-type',
    label: 'Health record type',
    values: [
      v('condition', 'Diagnosis or condition'),
      v('medication', 'Medication'),
      v('immunisation', 'Immunisation'),
      v('allergy', 'Allergy'),
      v('provider', 'Health care provider'),
      v('insurance', 'Health insurance'),
      v('hospitalization', 'Hospitalization'),
      // Increment 36 (AFCARS 1355.44(b)(9), (b)(13)): a health assessment or exam, and a pregnancy.
      v('assessment', 'Health assessment or exam'),
      v('pregnancy', 'Pregnancy'),
      // Increment 205 (A-19, C-2.5): raises the CANS reminder (assessment.health-follow-up).
      v('behavioural-health', 'Behavioural health and substance use'),
      // Video 10 validation (increments 216–218, C-2.5): the other Health sub-sections' records.
      ...HEALTH_SUBSECTION_RECORD_TYPES,
    ],
  },
  {
    key: 'income-source',
    label: 'Income source',
    values: [
      v('employment', 'Employment'),
      v('self-employment', 'Self-employment'),
      v('ssi', 'Supplemental Security Income'),
      v('ssa', 'Social Security benefits'),
      v('tanf', 'TANF cash assistance'),
      v('child-support', 'Child support'),
      v('unemployment', 'Unemployment insurance'),
      // Increment 97 (CJAMS 18-21): a program that promotes employment or removes barriers to it.
      v('employment-program', 'Employment program or activity'),
      v('other', 'Other'),
    ],
  },
  {
    key: 'income-frequency',
    label: 'How often',
    values: [
      v('weekly', 'Weekly'),
      v('every-two-weeks', 'Every two weeks'),
      // Increment 160: the deemed income calculation converts these to a month too.
      v('twice-a-month', 'Twice a month'),
      v('monthly', 'Monthly'),
      v('quarterly', 'Quarterly'),
      v('yearly', 'Yearly'),
    ],
  },
];
