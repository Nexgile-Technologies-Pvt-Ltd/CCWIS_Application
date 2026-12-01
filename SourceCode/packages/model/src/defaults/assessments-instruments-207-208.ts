import { BID_FOLLOW_UP } from './assessments-education.js';
import type { CodeTableDefault } from './assessments-screening.js';
import { LIFE_SKILLS_LEVEL, LIFE_SKILLS_POINTS, YOUTH_AGES } from './assessments-transition.js';

/**
 * Increments 207 and 208: the decision tables and code tables of the education forms (best interest
 * determination, transportation plan) and the transition forms (life skills, the supervised
 * independent living arrangement application). The forms themselves are in the form registry.
 */
export const INSTRUMENTS_207_208_RULES = [
  BID_FOLLOW_UP,
  LIFE_SKILLS_POINTS,
  LIFE_SKILLS_LEVEL,
  YOUTH_AGES,
] as const;

const list = (
  key: string,
  label: string,
  values: readonly (readonly [string, string])[],
): CodeTableDefault => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

export const INSTRUMENTS_207_208_CODE_TABLES: readonly CodeTableDefault[] = [
  // The keys are the Education record's `best-interest-determination` keys (the outcome is recorded there).
  list('bid-outcome', 'Best interests determination outcome', [
    [
      'transfer',
      "It is not in the student's best interests to remain enrolled in the school of origin. The student will be enrolled in the school serving the current residence.",
    ],
    ['remain', "It is in the student's best interests to remain enrolled in the school of origin"],
  ]),
  // The video does not open the Relationship list: generic values (open question).
  list('bid-participant-relationship', 'Best interests meeting participant relationship', [
    ['parent', 'Parent'],
    ['legal-guardian', 'Legal guardian'],
    ['parent-surrogate', 'Parent surrogate'],
    ['resource-parent', 'Resource parent'],
    ['student', 'Student'],
    ['student-attorney', "Student's attorney"],
    ['lea-representative', 'LEA representative'],
    ['cwa-representative', 'CWA representative'],
    ['other', 'Other'],
  ]),
  list('transport-lea-effort', 'Transportation efforts by the LEA', [
    [
      'existing-routes',
      'Exploration of existing school bus routes and public transportation to determine if feasible to add a stop or make some other low/no-cost request.',
    ],
    [
      'modified-option',
      'An existing transportation option can be reasonably modified to maintain the student in the school of origin from the new living placement.',
    ],
    ['other', 'Others.'],
  ]),
  list('transport-lea-determination', 'Transportation determination by the LEA', [
    [
      'none-modifiable',
      'No Existing Transportation Option Can Be Reasonably Modified To Maintain The Student In The School Of Origin From The New Living Placement.',
    ],
    [
      'modifiable',
      'An Existing Transportation Option Can Be Reasonably Modified To Maintain The Student In The School Of Origin From The New Living Placement.',
    ],
    [
      'exists',
      'An Existing Transportation Option That Can Maintain The Student In The School Of Origin From The New Living Placement Exists.',
    ],
  ]),
  list('sila-education-status', 'Independent living applicant educational status', [
    ['part-time', 'Enrolled part-time'],
    ['full-time', 'Enrolled full-time'],
    ['not-enrolled', 'Not enrolled'],
  ]),
  list('sila-degree', 'Independent living applicant degree pursuing', [
    ['hs-ged', 'HS Diploma/GED'],
    ['ba-bs', 'BA/BS'],
    ['training', 'Training Certification'],
    ['other', 'Other:'],
  ]),
  list('sila-employment-status', 'Independent living applicant employment status', [
    ['part-time', 'Part-time'],
    ['full-time', 'Full-time'],
    ['not-employed', 'Not employed'],
  ]),
  list('sila-arrangement', 'Supervised independent living arrangement', [
    ['own-home', 'Own apartment/house'],
    ['college-dorm', 'College dorm'],
    ['renting-room', 'Renting a room'],
    ['other', 'Other:'],
  ]),
  list('sila-contribution', 'Contribution to the cost of the arrangement', [
    ['work', 'Income from work/work-study'],
    ['grants', 'Grants/scholarships'],
    ['loans', 'Educational loans'],
    ['social-security', 'Social Security'],
    ['other', 'Other'],
  ]),
  list('sila-account-type', 'Bank account type', [
    ['checking', 'Checking'],
    ['savings', 'Savings'],
  ]),
  list('sila-yes-no-not-sure', 'Yes, no or not sure', [
    ['yes', 'Yes'],
    ['no', 'No'],
    ['not-sure', 'Not sure'],
  ]),
];
