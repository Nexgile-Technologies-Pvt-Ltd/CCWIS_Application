import type { CodeTableDefault } from './cps-ir.code-tables.js';

/** Increment 240 (B14): the youth transition plan's code tables. */
const v = (key: string, label: string) => ({ key, label });

export const TRANSITION_PLAN_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    // "Youth Transition Plan Version Generation Filters".
    key: 'ytp-range-type',
    label: 'YTP version range',
    values: [v('period', 'Period Range'), v('date', 'Date Range')],
  },
  { key: 'ytp-yes-no', label: 'YTP yes or no', values: [v('yes', 'Yes'), v('no', 'No')] },
  {
    key: 'ytp-yes-no-unsure',
    label: 'YTP yes, no or unsure',
    values: [v('yes', 'Yes'), v('no', 'No'), v('unsure', 'Unsure')],
  },
  {
    key: 'ytp-strength-by',
    label: 'YTP strengths identified by',
    values: [v('team', 'Team'), v('youth', 'Youth')],
  },
  {
    key: 'ytp-education-status',
    label: 'YTP current educational status',
    values: [
      v('full-time', 'Attending Full Time'),
      v('part-time', 'Part Time'),
      v('not-attending', 'Not Attending'),
      v('other', 'Other'),
    ],
  },
  {
    key: 'ytp-applied-for',
    label: 'YTP applied for',
    values: [
      v('scholarships', 'Scholarships'),
      v('internships', 'Internships'),
      v('fafsa', 'FAFSA'),
      v('etv', 'Education & Training Vouchers (ETV)'),
    ],
  },
  {
    key: 'ytp-employment-status',
    label: 'YTP current employment status',
    values: [v('full-time', 'Full'), v('part-time', 'Part Time')],
  },
  {
    key: 'ytp-transport-mode',
    label: 'YTP mode of transportation',
    values: [
      v('my-vehicle', 'My vehicle'),
      v('friend', 'Friend'),
      v('family', 'Family provides'),
      v('public', 'Public Transportation'),
      v('bicycle', 'Bicycle'),
      v('walk', 'Walk'),
      v('other', 'Other'),
    ],
  },
  {
    key: 'ytp-license-status',
    label: "YTP driver's license status",
    values: [
      v('have-license', 'Have License'),
      v('do-not-have', 'Do not have'),
      v('have-permit', 'Have Permit'),
    ],
  },
  {
    // DOCUMENTATION: the OFFICIAL DOCUMENTS rows, in order.
    key: 'ytp-official-document',
    label: 'YTP official document',
    values: [
      v('birth-certificate', 'Birth Certificate'),
      v('state-id', "Driver's License or State Identification Card"),
      v('social-security-card', 'Social Security Card'),
      v('passport', 'Passport'),
      v('immigration', 'Citizen/immigration documents (if applicable)'),
      v('verification-letter', 'Foster Care Verification Letter'),
      v('health-directive', 'Advanced Health Directive'),
      v('health-insurance', 'Health Insurance Information'),
      v('medical-records', 'Copy of Medical Records'),
      v('educational-records', 'Copy of Educational Records'),
    ],
  },
  {
    key: 'ytp-income-source',
    label: 'YTP regular source of income',
    values: [
      v('allowance', 'Allowance'),
      v('job', 'Part/Full Time Job'),
      v('inheritance', 'Inheritance'),
      v('other', 'Other'),
    ],
  },
  {
    key: 'ytp-money-location',
    label: 'YTP where my money is',
    values: [
      v('able', 'ABLE account'),
      v('caregiver', 'With Caregiver'),
      v('home', 'At Home'),
      v('bank', 'Bank'),
      v('snt', 'Special Need Trust (SNT)'),
    ],
  },
  {
    key: 'ytp-banking-status',
    label: 'YTP banking account status',
    values: [
      v('checking', 'Checking Account Open'),
      v('savings', 'Savings Account Open'),
      v('debit', 'Debit Card'),
      v('other', 'Other'),
    ],
  },
  {
    // SELF-CARE & HEALTH: the insurance rows, in order.
    key: 'ytp-insurance-kind',
    label: 'YTP insurance',
    values: [
      v('health', 'HEALTH'),
      v('vision', 'VISION'),
      v('behavioral-health', 'BEHAVIORAL HEALTH'),
      v('dental', 'DENTAL'),
    ],
  },
  {
    key: 'ytp-permanency-plan',
    label: 'YTP primary permanency plan',
    values: [
      v('reunification', 'Reunification'),
      v('adoption', 'Adoption'),
      v('guardianship', 'Guardianship'),
      v('appla', 'Another Planned Permanent Living Arrangement'),
    ],
  },
  {
    // YTP MEETING, Documents UPLOAD grid: SUBCATEGORY. "Youth signed document" is the one the
    // "Youth's Signature obtained on original document" box needs ("Please select Youth signed
    // document").
    key: 'ytp-document-subcategory',
    label: 'YTP document subcategory',
    values: [
      v('youth-signed', 'Youth signed document'),
      v('meeting-notes', 'YTP meeting notes'),
      v('other', 'Other'),
    ],
  },
];
