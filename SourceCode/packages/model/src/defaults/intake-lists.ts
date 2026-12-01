import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 173: the two CJAMS lists of the Kinship Navigation and ROA CPS details (regression suites
 * Stage 1 and Stage 3, sheet Kinship r10 "Type of Service Requested" and r11 "Suggested Type of
 * Resource", in the CJAMS order). The ROA CPS sheets name the same two fields without printing their
 * values, so ROA uses these lists too until the agency says otherwise (open question).
 */
const slug = (label: string) =>
  label
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const values = (labels: readonly string[]) => labels.map((label) => ({ key: slug(label), label }));

export const SERVICE_TYPES_REQUESTED = [
  'Adoption Subsidy',
  'Alcohol Abuse Counseling',
  'Approval of Adoption',
  'Assessment of Human Trafficking',
  'Budget',
  'Child Support',
  'Community Resources',
  'Crisis Intervention',
  'Custody and Guardianship',
  'Day Care',
  'Drug Abuse Counseling',
  'Education',
  'Enhanced Aftercare VPA',
  'Foster Home',
  'Home Study',
  'Housing',
  'Independent Living Child',
  'Job Search',
  'Kinship Care Services',
  'Legal',
  'Medical',
  'Mental Health Services',
  'Monetary Support',
  'Other',
  'OTO',
  'Private Provider',
  'Psycho-Therapeutic',
  'Relocation Assistance',
  'Rental Assistance',
  'Respite Services',
  'Respite Services-Children',
  'Senior Services',
  'Suspension of Placement',
  'Transportation',
] as const;

export const SUGGESTED_RESOURCE_TYPES = [
  'Adoptions',
  'Adoptive Family',
  'Agency Provided Services',
  'Church',
  'Community Resources',
  'Community Services',
  'Community Support Center',
  'Counselor-Private',
  'Counselor-Public',
  'Daycare',
  'DJJ',
  'Dllr/ Unemployment',
  'Drug And Alcohol Treatment',
  'Education',
  'Family Advocacy-Military',
  'Family Preservation',
  'Federal Government Agency',
  'Cash assistance (TANF) resources',
  'Food Stamps',
  'Foster Care',
  'Foster Family',
  'Health Department',
  'Housing',
  'Housing Authority',
  'In-Home Aid Services',
  'Insurance Carrier',
  'Kinship Care Services',
  'Law Enforcement',
  'Legal',
  'Local Government Agency',
  'Medical Assistance',
  'Medical Facility',
  'Mental Health',
  'Other',
  'Parent',
  'Private Agency',
  "Private Provider-Children's Aid",
  'Public Agency',
  'Relative',
  'Respite Services',
  'Senior Services',
  'State Alert',
  'TANF',
  'Utilities',
  'Volunteer Placement Adoptions',
] as const;

export const INTAKE_LIST_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'service-type-requested',
    label: 'Type of service requested',
    values: values(SERVICE_TYPES_REQUESTED),
  },
  {
    key: 'suggested-resource-type',
    label: 'Suggested type of resource',
    values: values(SUGGESTED_RESOURCE_TYPES),
  },
];
