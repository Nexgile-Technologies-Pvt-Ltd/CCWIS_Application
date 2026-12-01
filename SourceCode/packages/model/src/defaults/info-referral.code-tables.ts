import type { CodeTableDefault } from './cps-ir.code-tables.js';

const slug = (label: string) =>
  label
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** CJAMS screen-to-column mapping, Intake row 55: the I&R checkboxes, in the CJAMS order. */
export const IR_CHECKBOXES = [
  'Job Search',
  'Parental Stress',
  'I&R - Non-Aged',
  'Rental Assistance',
  'I&R - Aged',
  'Food',
  'Uncontrollable Child',
  'Crisis Intervention',
  'Health Need',
  'Day Care',
  'Domestic Violence',
  'Adult Protective Services',
  'Environmental Emergency Assistance',
  'Foster Care Provider Interest',
  'Worker Assigned',
  'Shelter',
  'Legal Issues',
  'Family Assistance (TANF) Center',
  'Kinship Information',
  'Child Support',
  'Substance Abuse',
  'I&R - Family',
  'Telephone Number',
  'Mental Health Need',
  'Environmental Emergency Assistance - Aged',
  'Other',
  'Clothing',
  'Custody Issues',
  'Environmental Emergency Assistance - Non-Aged',
  'To Be A Volunteer',
  'WIC',
  'Housing',
  'Adoption Interest',
  'MEAP',
  'Environmental Emergency Assistance - Family',
] as const;

/** Information and referral code tables (increment 173). */
export const IR_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'ir-checkbox',
    label: 'Information and referral',
    values: IR_CHECKBOXES.map((label) => ({ key: slug(label), label })),
  },
  {
    // TC_I&R_01 r15 shows "Referral made to another agency"; the rest of the list is not in the
    // sources: SYN placeholders the agency replaces (open question).
    key: 'ir-action-taken',
    label: 'I&R action taken',
    values: [
      { key: 'referral-made-to-another-agency', label: 'Referral made to another agency' },
      { key: 'syn-action-a', label: 'SYN action taken A (placeholder)' },
      { key: 'syn-action-b', label: 'SYN action taken B (placeholder)' },
    ],
  },
  {
    // TC_I&R_01 r15 shows "Transportation Assistance"; the rest are SYN placeholders (open question).
    key: 'ir-agency-type',
    label: 'I&R agency type',
    values: [
      { key: 'transportation-assistance', label: 'Transportation Assistance' },
      { key: 'syn-agency-type-a', label: 'SYN agency type A (placeholder)' },
      { key: 'syn-agency-type-b', label: 'SYN agency type B (placeholder)' },
    ],
  },
  // Increment 4 (product proposal, retired from the I&R form in increment 173): kept so answers
  // saved on info-referral.details v1 still read with their labels.
  {
    key: 'ir-request-type',
    label: 'Type of request',
    values: [
      { key: 'information', label: 'Information only' },
      { key: 'referral', label: 'Referral to a community resource' },
    ],
  },
  {
    key: 'resource-type',
    label: 'Area of need',
    values: [
      { key: 'basic-needs', label: 'Food, clothing or basic needs' },
      { key: 'housing', label: 'Housing or shelter' },
      { key: 'parenting', label: 'Parenting support' },
      { key: 'child-care', label: 'Child care' },
      { key: 'health', label: 'Health or mental health' },
      { key: 'substance-use', label: 'Substance use' },
      { key: 'financial', label: 'Financial assistance' },
      { key: 'legal', label: 'Legal help' },
      { key: 'other', label: 'Other' },
    ],
  },
];
