import type { Condition, DecisionRule, DecisionTable } from '@ccwis/engine-rules';

/**
 * The CJAMS person profile (increment 149; video 1 f0012–f0019, f0087–f0088, video 3 f0017–f0037):
 * the lists behind its dropdowns and the rules that make a question required, disabled or hidden by
 * the person's age. Lists the videos never open are product defaults (open questions in the brief);
 * agencies change them through configuration.
 */
type Values = readonly { key: string; label: string }[];
const list = (key: string, label: string, values: [string, string][]) => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })) as Values,
});

/** Minnesota's 87 counties (the first implementation; an agency replaces the list). */
const COUNTIES = [
  'Aitkin',
  'Anoka',
  'Becker',
  'Beltrami',
  'Benton',
  'Big Stone',
  'Blue Earth',
  'Brown',
  'Carlton',
  'Carver',
  'Cass',
  'Chippewa',
  'Chisago',
  'Clay',
  'Clearwater',
  'Cook',
  'Cottonwood',
  'Crow Wing',
  'Dakota',
  'Dodge',
  'Douglas',
  'Faribault',
  'Fillmore',
  'Freeborn',
  'Goodhue',
  'Grant',
  'Hennepin',
  'Houston',
  'Hubbard',
  'Isanti',
  'Itasca',
  'Jackson',
  'Kanabec',
  'Kandiyohi',
  'Kittson',
  'Koochiching',
  'Lac qui Parle',
  'Lake',
  'Lake of the Woods',
  'Le Sueur',
  'Lincoln',
  'Lyon',
  'McLeod',
  'Mahnomen',
  'Marshall',
  'Martin',
  'Meeker',
  'Mille Lacs',
  'Morrison',
  'Mower',
  'Murray',
  'Nicollet',
  'Nobles',
  'Norman',
  'Olmsted',
  'Otter Tail',
  'Pennington',
  'Pine',
  'Pipestone',
  'Polk',
  'Pope',
  'Ramsey',
  'Red Lake',
  'Redwood',
  'Renville',
  'Rice',
  'Rock',
  'Roseau',
  'St. Louis',
  'Scott',
  'Sherburne',
  'Sibley',
  'Stearns',
  'Steele',
  'Stevens',
  'Swift',
  'Todd',
  'Traverse',
  'Wabasha',
  'Wadena',
  'Waseca',
  'Washington',
  'Watonwan',
  'Wilkin',
  'Winona',
  'Wright',
  'Yellow Medicine',
];
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export const PERSON_PROFILE_CODE_TABLES = [
  list('name-prefix', 'Name prefix', [
    ['mr', 'Mr.'],
    ['mrs', 'Mrs.'],
    ['ms', 'Ms.'],
    ['miss', 'Miss'],
    ['dr', 'Dr.'],
  ]),
  list('name-suffix', 'Name suffix', [
    ['jr', 'Jr.'],
    ['sr', 'Sr.'],
    ['ii', 'II'],
    ['iii', 'III'],
    ['iv', 'IV'],
  ]),
  // CJAMS "Mother (Biological) Married at time of child's birth?" (video 1 f0019; AFCARS).
  list('mother-married-at-birth', "Mother married at the child's birth", [
    ['yes', 'Yes'],
    ['no', 'No'],
    ['unable-to-determine', 'Unable to determine'],
  ]),
  // "Is a US citizen?" Yes fills Primary Citizenship Of with this list's `usa` (video 1 f0088).
  list('country', 'Country of citizenship', [
    ['usa', 'United States of America'],
    ['canada', 'Canada'],
    ['mexico', 'Mexico'],
    ['guatemala', 'Guatemala'],
    ['honduras', 'Honduras'],
    ['el-salvador', 'El Salvador'],
    ['somalia', 'Somalia'],
    ['ethiopia', 'Ethiopia'],
    ['kenya', 'Kenya'],
    ['laos', 'Laos'],
    ['vietnam', 'Vietnam'],
    ['india', 'India'],
    ['other', 'Other'],
  ]),
  list('nationality', 'Nationality', [
    ['american', 'American'],
    ['canadian', 'Canadian'],
    ['mexican', 'Mexican'],
    ['guatemalan', 'Guatemalan'],
    ['honduran', 'Honduran'],
    ['salvadoran', 'Salvadoran'],
    ['somali', 'Somali'],
    ['ethiopian', 'Ethiopian'],
    ['kenyan', 'Kenyan'],
    ['lao', 'Lao'],
    ['hmong', 'Hmong'],
    ['vietnamese', 'Vietnamese'],
    ['indian', 'Indian'],
    ['other', 'Other'],
  ]),
  // Physical description (video 1 f0012): the dropdowns are never opened in the videos.
  list('hair-color', 'Hair colour', [
    ['black', 'Black'],
    ['brown', 'Brown'],
    ['blonde', 'Blonde'],
    ['red', 'Red'],
    ['gray', 'Gray'],
    ['white', 'White'],
    ['bald', 'Bald'],
    ['other', 'Other'],
  ]),
  list('hair-texture', 'Hair texture', [
    ['straight', 'Straight'],
    ['wavy', 'Wavy'],
    ['curly', 'Curly'],
    ['coily', 'Coily'],
    ['other', 'Other'],
  ]),
  list('eye-color', 'Eye colour', [
    ['brown', 'Brown'],
    ['blue', 'Blue'],
    ['green', 'Green'],
    ['hazel', 'Hazel'],
    ['gray', 'Gray'],
    ['black', 'Black'],
    ['other', 'Other'],
  ]),
  list('skin-tone', 'Skin tone', [
    ['light', 'Light'],
    ['medium', 'Medium'],
    ['olive', 'Olive'],
    ['brown', 'Brown'],
    ['dark', 'Dark'],
    ['other', 'Other'],
  ]),
  list('physical-build', 'Physical build', [
    ['small', 'Small'],
    ['slim', 'Slim'],
    ['medium', 'Medium'],
    ['athletic', 'Athletic'],
    ['heavy', 'Heavy'],
    ['other', 'Other'],
  ]),
  list('glasses', 'Glasses', [
    ['yes', 'Yes'],
    ['no', 'No'],
  ]),
  // CJAMS Add New Address "Known danger at address?*" (video 1 f0871; video 3 f0075).
  list('known-danger', 'Known danger at the address', [
    ['yes', 'Yes'],
    ['no', 'No'],
    ['unknown', 'Unknown'],
  ]),
  list(
    'county',
    'County',
    COUNTIES.map((c) => [slug(c), c]),
  ),
  // CJAMS Add New Email "Type*" (video 1 f0115): the values are not shown; product defaults.
  list('email-type', 'E-mail type', [
    ['personal', 'Personal'],
    ['work', 'Work'],
    ['school', 'School'],
    ['other', 'Other'],
  ]),
];

/** CJAMS Address Type* values (video 1 f0871–f0876, video 3 f0543–f0545), in CJAMS order. */
export const ADDRESS_TYPE_VALUES: Values = [
  { key: 'assisted-living', label: 'Assisted living' },
  { key: 'business', label: 'Business' },
  { key: 'correctional-facility', label: 'Correctional facility' },
  { key: 'dda-group-home', label: 'DDA group home' },
  { key: 'district-office', label: 'District office' },
  { key: 'family-friend-home', label: "Family member or friend's home" },
  { key: 'home', label: 'Home' },
  { key: 'hospital', label: 'Hospital' },
  { key: 'incident-location', label: 'Incident location' },
  { key: 'mailing', label: 'Mailing' },
  { key: 'main-office', label: 'Main office' },
  { key: 'nursing-home', label: 'Nursing home' },
  { key: 'other', label: 'Other' },
  { key: 'permanent-home', label: 'Permanent home' },
  { key: 'provider-location', label: 'Provider location' },
  { key: 'provider-payment', label: 'Provider payment' },
  { key: 'psychiatric-facility', label: 'Psychiatric facility' },
  { key: 'residential', label: 'Residential' },
];

/**
 * CJAMS Living Arrangement* values (video 1 f0915–f0918), in CJAMS order. Increment 180: the full
 * list of 29 from the CJAMS Person Profile functional document (§ Living Arrangement), including
 * the two ICPC values (fidelity audit ICPC-3).
 */
export const LIVING_ARRANGEMENT_VALUES: [string, string][] = [
  ['adult-correctional-institution', 'Adult correctional institution'],
  ['college', 'College'],
  ['djs-funded-facility', 'Juvenile justice funded facility/not detention'],
  ['er-medical', 'ER medical'],
  ['er-psychiatric', 'ER psychiatric'],
  ['fathers-home', "Father's home"],
  ['father-stepmother-home', 'Father & stepmother/paramour home'],
  ['foster-care-home', 'Foster care - home'],
  ['foster-care-non-foster-home', 'Foster care - non-foster home setting'],
  ['halfway-house', 'Halfway house'],
  ['homeless', 'Homeless'],
  ['homeless-shelter', 'Homeless shelter'],
  ['icpc-adoptive-home-incoming', 'ICPC adoptive home - incoming'],
  ['icpc-foster-home-incoming', 'ICPC foster home - incoming'],
  ['inpatient-medical-care', 'Inpatient medical care'],
  ['inpatient-psychiatric-hospital', 'Inpatient psychiatric hospital'],
  ['job-corps', 'Job Corps'],
  ['mother-baby-program', 'Mother/baby program'],
  ['mother-father-home', "Mother & father's home"],
  ['mothers-home', "Mother's home"],
  ['mother-stepfather-home', 'Mother & stepfather/paramour home'],
  ['own-home', 'Own home/apartment'],
  ['relative-fictive-kin-home', 'Relative/fictive kin home'],
  ['respite-care', 'Respite care'],
  ['runaway', 'Runaway'],
  ['secure-juvenile-detention', 'Secure juvenile detention'],
  ['sila-home', 'Supervised independent living home/apartment'],
  ['summer-camp', 'Summer camp'],
  ['trial-visit-home', 'Trial visit home'],
];

/**
 * Age groups for the profile rules: under `infantUnderMonths` months is an infant, under
 * `adultFromYears` years a child, otherwise an adult. With no date of birth the group is `unknown`.
 */
export const PROFILE_AGE_GROUPS: DecisionTable = {
  key: 'person.profile-age-groups',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'infant-under-months', when: [{ eq: 'infant-under-months' }], then: { value: 12 } },
    { id: 'adult-from-years', when: [{ eq: 'adult-from-years' }], then: { value: 18 } },
  ],
};

const ANY: Condition = { any: true };
const YOUNG: Condition = { in: ['infant', 'child'] };
type Out = { required?: boolean; enabled?: boolean; shown?: boolean };
const rule = (id: string, field: string, age: Condition, mode: Condition, then: Out): DecisionRule => ({
  id,
  when: [{ eq: field }, age, mode],
  then: { required: false, enabled: true, shown: true, ...then },
});

/**
 * Which profile questions are required, enabled or shown, by field, age group and save mode (`add`:
 * the person is added at intake; `update`: the profile is saved again). Video evidence: Gender*,
 * Race*, Ethnicity* and the four safety questions on the add form (video 1 f0012, f0014); Date of
 * Birth* once saved (f0087); for a child the adoption, prior guardianship and both ICWA questions
 * gain * and "Mother married" shows, Marital Status loses * and "Sex offender registry checked" is
 * disabled (f0018, f0019, f0088; video 3 f0035, f0037); "Safe haven baby" and "Substance exposed new
 * born" are disabled for the adult and for children of 7 and 9 (infant only). FIRST hit: the first
 * matching row wins; a field with no row is optional, enabled and shown.
 */
export const PROFILE_RULES: DecisionTable = {
  key: 'person.profile-rules',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['field', 'ageGroup', 'mode'],
  outputs: ['required', 'enabled', 'shown'],
  rules: [
    rule('sex', 'sex', ANY, ANY, { required: true }),
    rule('races', 'races', ANY, ANY, { required: true }),
    rule('ethnicity', 'ethnicity', ANY, ANY, { required: true }),
    rule('birth-date-update', 'birthDate', ANY, { eq: 'update' }, { required: true }),
    rule('worker-safety', 'workerSafety', ANY, ANY, { required: true }),
    rule('prior-adoption-child', 'priorAdoption', YOUNG, ANY, { required: true }),
    rule('prior-guardianship-child', 'priorGuardianship', YOUNG, ANY, { required: true }),
    rule('icwa-inquiry-child', 'icwaInquiry', YOUNG, ANY, { required: true }),
    rule('icwa-definition-child', 'icwaUnderDefinition', YOUNG, ANY, { required: true }),
    rule('mother-married-child', 'motherMarried', YOUNG, ANY, {}),
    rule('mother-married-other', 'motherMarried', ANY, ANY, { shown: false }),
    rule('marital-adult', 'maritalStatus', { eq: 'adult' }, ANY, { required: true }),
    rule('sex-offender-child', 'sexOffenderChecked', YOUNG, ANY, { enabled: false }),
    rule('safe-haven-infant', 'safeHavenBaby', { eq: 'infant' }, ANY, {}),
    rule('safe-haven-other', 'safeHavenBaby', ANY, ANY, { enabled: false }),
    rule('sen-infant', 'substanceExposedNewborn', { eq: 'infant' }, ANY, {}),
    rule('sen-other', 'substanceExposedNewborn', ANY, ANY, { enabled: false }),
  ],
};

/** The fields the profile rules name (the API and the page evaluate each one). */
export const PROFILE_RULE_FIELDS = [
  'sex',
  'races',
  'ethnicity',
  'birthDate',
  'workerSafety',
  'priorAdoption',
  'priorGuardianship',
  'icwaInquiry',
  'icwaUnderDefinition',
  'motherMarried',
  'maritalStatus',
  'sexOffenderChecked',
  'safeHavenBaby',
  'substanceExposedNewborn',
] as const;

/**
 * CJAMS relationship toast "Please enter the Marital Status (mandatory) for the Caregiver in Person
 * Profile" (video 1 f0030, f0036; video 3 f0044): shown when a caregiver's marital status is one of
 * these. The video shows it for a caregiver whose status is Unknown; '' means not recorded.
 */
export const CAREGIVER_MARITAL_STATUS: DecisionTable = {
  key: 'person.caregiver-marital-status',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['maritalStatus'],
  outputs: ['warn'],
  rules: [
    { id: 'missing', when: [{ in: ['', 'unknown'] }], then: { warn: true } },
    { id: 'recorded', when: [ANY], then: { warn: false } },
  ],
};

export const PERSON_PROFILE_RULES = [PROFILE_AGE_GROUPS, PROFILE_RULES, CAREGIVER_MARITAL_STATUS] as const;
