import { PERSONS } from './fixtures-cps-ir';
import { EDUCATION_CODES, EDUCATION_KINDS, EDUCATION_MOCKS, EDUCATION_RECORD } from './fixtures-education';

/** A person profile (increment 10), synthetic. */
const row = (id: string, fields: Record<string, unknown>) => ({
  id,
  version: 0,
  fromOn: null,
  toOn: null,
  note: null,
  updatedAt: '2026-10-01T10:00:00.000Z',
  ...fields,
});

export const PERSON_PROFILE = {
  ...PERSONS.child,
  version: 3,
  // Increment 97 (CJAMS 18-21): two conditions met from the person's records.
  extendedCare: {
    fromAge: 18,
    toAge: 21,
    anyMet: true,
    conditions: [
      { key: 'secondary', met: true, source: 'Education: SYN High School' },
      { key: 'post-secondary', met: false, source: null },
      { key: 'employment-program', met: false, source: null },
      { key: 'employed-80', met: true, source: 'Employment: SYN Cafe' },
      { key: 'medical-condition', met: false, source: null },
    ],
  },
  primaryLanguage: 'spanish',
  interpreterNeeded: true,
  races: ['white'],
  ethnicity: 'hispanic',
  tribalAffiliation: null,
  deathDate: null,
  // Increment 149 (CJAMS person profile).
  sex: 'f',
  middleName: 'SYN Middle',
  priorAdoption: 'no',
  priorGuardianship: 'no',
  icwaInquiry: 'no',
  icwaUnderDefinition: 'unknown',
  motherMarried: 'unable-to-determine',
  usCitizen: 'yes',
  citizenship: 'usa',
  nationality: 'american',
  sexOffenderChecked: false,
  judiciaryCaseSearch: true,
  safeHavenBaby: false,
  birthMatch: false,
  substanceExposedNewborn: false,
  senHistory: [
    { value: true, on: '2024-03-04', by: 'syn-user-0001' },
    { value: false, on: '2024-05-01', by: 'syn-user-0001' },
  ],
  physical: { heightFeet: 2, heightInches: 10, hairColor: 'brown', eyes: 'Brown (recorded earlier)' },
  createdAt: '2026-09-01T10:00:00.000Z',
  canSeeSensitive: true,
  sections: {
    names: {
      restricted: false,
      items: [row('n1', { type: 'aka', givenName: 'Ave', familyName: 'Testcase' })],
    },
    identifiers: {
      restricted: false,
      items: [row('i1', { type: 'medicaid', value: '•••• 2345', verifiedOn: null })],
    },
    addresses: {
      restricted: false,
      items: [
        row('a2', {
          type: 'home',
          line1: '2 SYN Avenue',
          line2: null,
          city: 'SYN Town',
          state: 'MN',
          postalCode: null,
          county: 'ramsey',
          confidential: false,
          fromOn: '2026-09-01',
          knownDanger: 'no',
          householdMember: true,
          approximateDuration: 'SYN two months',
          isCurrent: true,
        }),
        row('a1', {
          type: 'home',
          line1: '1 SYN Street',
          line2: null,
          city: 'SYN City',
          state: null,
          postalCode: null,
          county: null,
          confidential: false,
          toOn: '2026-09-01',
        }),
      ],
    },
    contacts: {
      restricted: false,
      items: [
        row('c1', { type: 'mobile', value: '555-0100', preferred: true, safeToContact: true }),
        row('c2', {
          type: 'email',
          emailType: 'personal',
          value: 'avery@example.test',
          preferred: true,
          safeToContact: true,
        }),
      ],
    },
    safety: {
      restricted: false,
      items: [
        row('s1', { question: 'danger-to-self', answer: 'no', reason: null }),
        row('s2', { question: 'mentally-impaired', answer: 'no', reason: null }),
        row('s3', { question: 'danger-to-worker', answer: 'unknown', reason: 'SYN not met yet' }),
        row('s4', { question: 'mental-illness-signs', answer: 'no', reason: null }),
      ],
    },
    education: {
      restricted: false,
      // Increment 155: a CJAMS education record (fixtures-education.ts).
      items: [row('e1', EDUCATION_RECORD)],
    },
    health: {
      restricted: false,
      items: [
        row('h1', {
          type: 'medication',
          description: 'SYN medication',
          psychotropic: true,
          provider: 'SYN Clinic',
        }),
      ],
    },
    income: { restricted: false, items: [] },
  },
  relationships: [
    {
      id: 'r1',
      type: 'parent',
      direction: 'is',
      otherPersonId: PERSONS.parent.id,
      otherName: 'Jordan Testcase',
    },
  ],
};

export const PERSON_CODES: Record<string, { key: string; label: string }[]> = {
  // Increment 173 (CJAMS "Select Substance Class"): SYN placeholders.
  'sen-substance-class': [{ key: 'syn-substance-class-a', label: 'SYN substance class A (placeholder)' }],
  ...EDUCATION_CODES,
  'extended-care-condition': [
    { key: 'secondary', label: 'Youth completing secondary school or equivalent' },
    { key: 'employed-80', label: 'Youth employed at least 80 hours per month' },
  ],
  race: [
    { key: 'white', label: 'White' },
    { key: 'asian', label: 'Asian' },
  ],
  ethnicity: [{ key: 'hispanic', label: 'Hispanic or Latino' }],
  language: [{ key: 'spanish', label: 'Spanish' }],
  'person-name-type': [{ key: 'aka', label: 'Also known as' }],
  'identifier-type': [{ key: 'medicaid', label: 'Medicaid number' }],
  'address-type': [
    { key: 'home', label: 'Home' },
    { key: 'permanent-home', label: 'Permanent home' },
  ],
  'contact-method-type': [
    { key: 'mobile', label: 'Cell' },
    { key: 'email', label: 'Email' },
  ],
  // Increment 149 (CJAMS person profile lists).
  sex: [
    { key: 'f', label: 'Female' },
    { key: 'm', label: 'Male' },
    { key: 'other', label: 'Other' },
  ],
  'prior-permanency': [
    { key: 'abandoned', label: 'Not known: the child was abandoned' },
    { key: 'no', label: 'No' },
    { key: 'yes', label: 'Yes' },
  ],
  'yes-no-unknown': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
    { key: 'unknown', label: 'Unknown' },
  ],
  'mother-married-at-birth': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
    { key: 'unable-to-determine', label: 'Unable to determine' },
  ],
  'marital-status': [
    { key: 'single', label: 'Single (never married)' },
    { key: 'unknown', label: 'Unknown' },
  ],
  'name-prefix': [{ key: 'ms', label: 'Ms.' }],
  'name-suffix': [{ key: 'jr', label: 'Jr.' }],
  country: [
    { key: 'usa', label: 'United States of America' },
    { key: 'canada', label: 'Canada' },
  ],
  nationality: [{ key: 'american', label: 'American' }],
  'hair-color': [{ key: 'brown', label: 'Brown' }],
  'hair-texture': [{ key: 'curly', label: 'Curly' }],
  'eye-color': [{ key: 'brown', label: 'Brown' }],
  'skin-tone': [{ key: 'medium', label: 'Medium' }],
  'physical-build': [{ key: 'slim', label: 'Slim' }],
  glasses: [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  'us-state': [{ key: 'MN', label: 'Minnesota' }],
  county: [
    { key: 'hennepin', label: 'Hennepin' },
    { key: 'ramsey', label: 'Ramsey' },
  ],
  'known-danger': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
    { key: 'unknown', label: 'Unknown' },
  ],
  'email-type': [{ key: 'personal', label: 'Personal' }],
  'person-living-arrangement': [{ key: 'mothers-home', label: "Mother's home" }],
  'health-record-type': [{ key: 'medication', label: 'Medication' }],
  'income-source': [{ key: 'employment', label: 'Employment' }],
  'income-frequency': [{ key: 'monthly', label: 'Monthly' }],
};

/** Increment 149: `person.profile-rules` as the product defaults give them (child and adult shown). */
const open = { required: false, enabled: true, shown: true };
const req = { required: true, enabled: true, shown: true };
const off = { required: false, enabled: false, shown: true };
const group = (young: boolean, infant: boolean, update: boolean) => ({
  sex: req,
  races: req,
  ethnicity: req,
  birthDate: update ? req : open,
  workerSafety: req,
  priorAdoption: young ? req : open,
  priorGuardianship: young ? req : open,
  icwaInquiry: young ? req : open,
  icwaUnderDefinition: young ? req : open,
  motherMarried: young ? open : { required: false, enabled: true, shown: false },
  maritalStatus: !young ? req : open,
  sexOffenderChecked: young ? off : open,
  safeHavenBaby: infant ? open : off,
  substanceExposedNewborn: infant ? open : off,
});
const mode = (update: boolean) => ({
  infant: group(true, true, update),
  child: group(true, false, update),
  adult: group(false, false, update),
  unknown: { ...group(false, false, update), maritalStatus: open },
});
export const PROFILE_RULES = {
  thresholds: { infantUnderMonths: 12, adultFromYears: 18, senEligibleUnderDays: 65 },
  rules: { add: mode(false), update: mode(true) },
  // Increment 179 (CJAMS Person Module r43–r47).
  followUps: {
    icwaMembership: { parent: 'icwaInquiry', parentValue: 'yes', required: true },
    icwaTribeName: { parent: 'icwaInquiry', parentValue: 'yes', required: true },
    icwaLegalNotice: { parent: 'icwaUnderDefinition', parentValue: 'yes', required: true },
    icwaNotifiedOn: { parent: 'icwaLegalNotice', parentValue: 'yes', required: true },
  },
};

/** Increment 115: profile records (CJAMS Military and the other configured tabs). */
export const PERSON_RECORD_MOCKS: Record<string, unknown> = {
  [`/persons/${PERSON_PROFILE.id}/records`]: {
    kinds: [
      { kind: 'living-arrangement', form: 'person.living-arrangement', label: 'Living arrangement' },
      { kind: 'military', form: 'person.military', label: 'Military service' },
      ...EDUCATION_KINDS,
    ],
    // Increment 149: the people related to the person (CJAMS Primary / Secondary Caregiver).
    relatedPersons: [{ key: PERSONS.parent.id, label: 'Jordan Testcase' }],
    items: [
      {
        id: 'syn-rec-1',
        kind: 'military',
        answers: { branch: 'army', serviceId: 'SYN-001' },
        completedAt: '2026-10-01T15:00:00Z',
      },
    ],
  },
  '/person/profile-rules': PROFILE_RULES,
  ...EDUCATION_MOCKS,
  '/work/forms/person.living-arrangement': {
    version: 2,
    definition: {
      key: 'person.living-arrangement',
      version: 2,
      sections: [
        {
          key: 'arrangement',
          label: 'Living arrangement',
          fields: [
            {
              key: 'type',
              label: 'Living arrangement type',
              type: 'select',
              codeTable: 'person-living-arrangement',
              required: true,
            },
            { key: 'startOn', label: 'Start date', type: 'date', required: true },
            { key: 'endOn', label: 'End date', type: 'date', required: false },
            { key: 'priorToPlacement', label: 'Living arrangement prior to placement', type: 'checkbox' },
            {
              key: 'primaryCaregiver',
              label: 'Primary caregiver',
              type: 'select',
              codeTable: '@related-persons',
            },
            {
              key: 'secondaryCaregiver',
              label: 'Secondary caregiver',
              type: 'select',
              codeTable: '@related-persons',
            },
            {
              key: 'description',
              label: 'Living arrangement description',
              type: 'textarea',
              maxLength: 4000,
            },
          ],
        },
      ],
    },
  },
  '/work/forms/person.military': {
    version: 1,
    definition: {
      key: 'person.military',
      version: 1,
      sections: [
        {
          key: 'service',
          label: 'Service information',
          fields: [
            { key: 'branch', label: 'Branch', type: 'select', codeTable: 'military-branch', required: true },
            { key: 'serviceId', label: 'Service ID', type: 'text', required: true, maxLength: 200 },
          ],
        },
      ],
    },
  },
};
