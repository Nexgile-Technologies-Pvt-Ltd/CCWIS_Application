/**
 * The NYTD data elements (National Youth in Transition Database, 45 CFR 1356.83(g)(1)–(58);
 * increment 159). The element list is federal law and is product-owned (ADR-012): an agency does
 * not change it. What an agency configures is the mapping of its codes to the federal values
 * (`reporting.nytd-mapping`), the parameters (`reporting.nytd-parameters`) and the compliance rules
 * (`reporting.nytd-validation`).
 *
 * `appliesTo` says which youth's record the element is reported for:
 * - `all`: every youth in the file (general and demographic, (g)(1)–(13));
 * - `served`: youth in the served population, 1356.81(a) ((g)(14)–(33));
 * - `survey`: youth in the baseline or follow-up population, 1356.81(b)–(c) ((g)(34) and (36));
 * - `participated`: survey youth whose outcomes reporting status is "youth participated"
 *   ((g)(35) and (37)–(58)).
 *
 * `values` is the federal value list, worded after the regulation; an element without a list is a
 * date, a code or a number. `related` names the element a conditional answer depends on ((g)(53)
 * on (g)(52); (g)(56)–(58) on (g)(55)). The wording of the values must be checked against the
 * enumerations of ACF's NYTD XML schema before a file is transmitted (open question Q159-1).
 */
export type NytdApplies = 'all' | 'served' | 'survey' | 'participated';
export type NytdGroup = 'general' | 'demographic' | 'characteristic' | 'service' | 'outcome';

export interface NytdElement {
  readonly n: number;
  readonly cite: string;
  readonly label: string;
  readonly group: NytdGroup;
  readonly appliesTo: NytdApplies;
  readonly values?: readonly string[];
  readonly related?: number;
}

export const NYTD_YES_NO = ['yes', 'no'] as const;
const YND = ['yes', 'no', 'declined'] as const;
const YNDK = ['yes', 'no', "don't know", 'declined'] as const;
const YNDKNA = ['yes', 'no', "don't know", 'declined', 'not applicable'] as const;
const YNDNA = ['yes', 'no', 'declined', 'not applicable'] as const;

export const NYTD_REPORTING_STATUS = [
  'youth participated',
  'youth declined',
  'parent declines',
  'youth incapacitated',
  'youth incarcerated',
  'youth runaway or missing',
  'unable to locate youth',
  'youth deceased',
] as const;

const e = (
  n: number,
  label: string,
  group: NytdGroup,
  appliesTo: NytdApplies,
  values?: readonly string[],
  related?: number,
): NytdElement => ({
  n,
  cite: `1356.83(g)(${n})`,
  label,
  group,
  appliesTo,
  ...(values ? { values } : {}),
  ...(related ? { related } : {}),
});
const service = (n: number, label: string) => e(n, label, 'service', 'served', NYTD_YES_NO);
const outcome = (n: number, label: string, values: readonly string[] = YND, related?: number) =>
  e(n, label, 'outcome', 'participated', values, related);

export const NYTD_ELEMENTS: readonly NytdElement[] = [
  e(1, 'State', 'general', 'all'),
  e(2, 'Report date', 'general', 'all'),
  e(3, 'Record number', 'general', 'all'),
  e(4, 'Date of birth', 'demographic', 'all'),
  e(5, 'Sex', 'demographic', 'all', ['male', 'female']),
  e(6, 'Race: American Indian or Alaska Native', 'demographic', 'all', NYTD_YES_NO),
  e(7, 'Race: Asian', 'demographic', 'all', NYTD_YES_NO),
  e(8, 'Race: Black or African American', 'demographic', 'all', NYTD_YES_NO),
  e(9, 'Race: Native Hawaiian or Other Pacific Islander', 'demographic', 'all', NYTD_YES_NO),
  e(10, 'Race: White', 'demographic', 'all', NYTD_YES_NO),
  e(11, 'Race: unknown', 'demographic', 'all', NYTD_YES_NO),
  e(12, 'Race: declined', 'demographic', 'all', NYTD_YES_NO),
  e(13, 'Hispanic or Latino ethnicity', 'demographic', 'all', ['yes', 'no', 'unknown', 'declined']),
  e(14, 'Foster care status: services', 'characteristic', 'served', NYTD_YES_NO),
  e(15, 'Local agency', 'characteristic', 'served'),
  e(16, 'Federally recognized tribe', 'characteristic', 'served', NYTD_YES_NO),
  e(17, 'Adjudicated delinquent', 'characteristic', 'served', NYTD_YES_NO),
  e(18, 'Educational level', 'characteristic', 'served', [
    'under 6',
    '6',
    '7',
    '8',
    '9',
    '10',
    '11',
    '12',
    'post secondary',
    'college',
  ]),
  e(19, 'Special education', 'characteristic', 'served', NYTD_YES_NO),
  service(20, 'Independent living needs assessment'),
  service(21, 'Academic support'),
  service(22, 'Post-secondary educational support'),
  service(23, 'Career preparation'),
  service(24, 'Employment programs or vocational training'),
  service(25, 'Budget and financial management'),
  service(26, 'Housing education and home management training'),
  service(27, 'Health education and risk prevention'),
  service(28, 'Family support and healthy marriage education'),
  service(29, 'Mentoring'),
  service(30, 'Supervised independent living'),
  service(31, 'Room and board financial assistance'),
  service(32, 'Education financial assistance'),
  service(33, 'Other financial assistance'),
  e(34, 'Outcomes reporting status', 'outcome', 'survey', NYTD_REPORTING_STATUS),
  e(35, 'Date of outcome data collection', 'outcome', 'participated'),
  e(36, 'Foster care status: outcomes', 'outcome', 'survey', NYTD_YES_NO),
  outcome(37, 'Current full-time employment'),
  outcome(38, 'Current part-time employment'),
  outcome(39, 'Employment-related skills'),
  outcome(40, 'Social Security'),
  outcome(41, 'Educational aid'),
  outcome(42, 'Public financial assistance'),
  outcome(43, 'Public food assistance'),
  outcome(44, 'Public housing assistance'),
  outcome(45, 'Other financial support'),
  outcome(46, 'Highest educational certification received', [
    'high school diploma or GED',
    'vocational certificate',
    'vocational license',
    "associate's degree",
    "bachelor's degree",
    'higher degree',
    'none of the above',
    'declined',
  ]),
  outcome(47, 'Current enrollment and attendance'),
  outcome(48, 'Connection to adult'),
  outcome(49, 'Homelessness'),
  outcome(50, 'Substance abuse referral'),
  outcome(51, 'Incarceration'),
  outcome(52, 'Children'),
  outcome(53, "Marriage at child's birth", YNDNA, 52),
  outcome(54, 'Medicaid', YNDK),
  outcome(55, 'Other health insurance coverage', YNDK),
  outcome(56, 'Health insurance type: medical', YNDKNA, 55),
  outcome(57, 'Health insurance type: mental health', YNDKNA, 55),
  outcome(58, 'Health insurance type: prescription drugs', YNDKNA, 55),
];

/** The service categories (g)(20)–(g)(33) by their element number. */
export const NYTD_SERVICE_ELEMENTS = NYTD_ELEMENTS.filter((x) => x.group === 'service').map((x) => x.n);

/**
 * Where each outcome answer comes from on the NYTD survey record (`person.nytd`, kind `nytd`): the
 * form field for elements (g)(34), (35) and (37)–(58). (g)(36) is derived from the case data.
 */
export const NYTD_SURVEY_FIELDS: Readonly<Record<number, string>> = {
  34: 'reportingStatus',
  35: 'surveyedOn',
  37: 'employedFullTime',
  38: 'employedPartTime',
  39: 'jobTraining',
  40: 'socialSecurity',
  41: 'educationalAid',
  42: 'publicFinancialAssistance',
  43: 'publicFoodAssistance',
  44: 'publicHousingAssistance',
  45: 'otherSupport',
  46: 'highestDegree',
  47: 'enrolled',
  48: 'connectedAdult',
  49: 'homeless',
  50: 'substanceReferral',
  51: 'incarcerated',
  52: 'children',
  53: 'marriedAtBirth',
  54: 'medicaid',
  55: 'otherInsurance',
  56: 'insuranceMedical',
  57: 'insuranceMentalHealth',
  58: 'insurancePrescription',
};
