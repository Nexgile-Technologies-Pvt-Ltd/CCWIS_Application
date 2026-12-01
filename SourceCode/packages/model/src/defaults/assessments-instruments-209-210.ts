import type { DecisionTable } from '@ccwis/engine-rules';
import { HOME_HEALTH_FOLLOW_UP } from './assessments-home-health.js';
import { MEETING_REFERRAL_FOLLOW_UP } from './assessments-meeting-referral.js';
import { PLACEMENT_NOTICE_FOLLOW_UP } from './assessments-placement-notice.js';

export { FACILITATED_MEETING_REFERRAL } from './assessments-meeting-referral.js';
export { PLACEMENT_REQUEST } from './assessments-placement-request.js';
export { HOME_HEALTH_REPORT } from './assessments-home-health.js';
export { PLACEMENT_NOTICE } from './assessments-placement-notice.js';
export { HOME_HEALTH_FOLLOW_UP, MEETING_REFERRAL_FOLLOW_UP, PLACEMENT_NOTICE_FOLLOW_UP };

/**
 * Increments 209–210: the placement instruments' rules and option lists (the forms are in the form
 * registry). Owner decision Q3 (2026-11-04): accepting a facilitated meeting referral assigns a
 * meeting facilitator from a facilitation unit; which templates do that, and with which assignment
 * responsibility, is `assessment.accept-assignment` (no row: no assignment offered).
 */
export const ACCEPT_ASSIGNMENT: DecisionTable = {
  key: 'assessment.accept-assignment',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['template'],
  outputs: ['responsibility'],
  rules: [
    {
      id: 'facilitated-meeting-referral',
      when: [{ eq: 'facilitated-meeting-referral' }],
      then: { responsibility: 'meeting-facilitator' },
    },
  ],
};

export const INSTRUMENTS_209_210_RULES = [
  MEETING_REFERRAL_FOLLOW_UP,
  HOME_HEALTH_FOLLOW_UP,
  PLACEMENT_NOTICE_FOLLOW_UP,
  ACCEPT_ASSIGNMENT,
] as const;

const list = (key: string, label: string, values: [string, string][]) => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

export const INSTRUMENTS_209_210_CODE_TABLES = [
  // Raised when the record is saved (not on approval): workflow `publishSaveFollowUps`.
  list('assessment-save-follow-up', 'Assessment follow-up (on save)', [
    ['none', 'No follow-up'],
    ['placement-request', 'Placement Request required'],
    ['out-of-home-safety-assessment', 'Out-of-home safety assessment required'],
  ]),
  list('assessment-submit-review', 'Submit for approval', [
    ['not-reviewed', 'Not Reviewed'],
    ['review', 'Review'],
  ]),
  list('meeting-placement-type', 'Placement type considered at the meeting', [
    ['foster-home', 'Foster Home'],
    ['group-home', 'Group Home'],
    ['independent-living', 'Independent Living'],
    ['kinship', 'Kinship'],
    ['home-not-removed', 'Home - Not Removed'],
    ['na', 'N/A'],
  ]),
  list('youth-pronoun', 'Pronoun', [
    ['he', 'He/Him/His'],
    ['she', 'She/Her/Hers'],
    ['they', 'They/Them/Theirs'],
    ['other', 'Other-Please Specify'],
  ]),
  list('persons-verified', 'Persons tab verified', [['confirmed', 'Confirmed']]),
  list('tribal-membership-status', 'Tribal membership', [
    ['member', 'Current member'],
    ['eligible', 'Eligible for status'],
  ]),
  list('youth-living-situation', 'Where the youth is living', [
    ['parent-home', 'Home of Parent or Legal Guardian'],
    ['placement', 'Placement'],
    ['living-arrangement', 'Living Arrangement'],
  ]),
  // Seeded values (the video does not open the list): Q-209-6.
  list('family-team-meeting-status', 'Family Team Meeting status', [
    ['scheduled', 'Scheduled'],
    ['held', 'Held'],
    ['not-scheduled', 'Not scheduled'],
  ]),
  list('placement-document-status', 'Document status', [
    ['completed', 'Completed'],
    ['pending', 'Pending'],
    ['not-applicable', 'Not Applicable'],
  ]),
  list('school-record-status', 'School records status', [
    ['completed', 'Completed'],
    ['pending', 'Pending'],
    ['none-not-school-age', 'No school records available/Not school age'],
  ]),
  list('family-composition-role', 'Family member', [
    ['mother', 'Mother/Legal Guardian'],
    ['father', 'Father/Legal Guardian'],
    ['legal-guardian', 'Legal Guardian (if not mother or father)'],
    ['head-of-household', 'Head of Household (if not mother/father)'],
    ['other', 'Other (e.g. spouse/partner)'],
  ]),
  list('ftdm-determination', 'FTDM determination', [
    [
      'clinical-needs',
      "The child's current clinical needs cannot be met in a family member's, a resource (foster) family's home, or another family based placement setting",
    ],
    [
      'contrary-to-welfare',
      'Placement in a foster family home is contrary to the welfare of the child and public safety',
    ],
  ]),
  list('home-neighborhood-type', 'Type of neighborhood', [
    ['residential', 'Residential'],
    ['commercial', 'Commercial'],
  ]),
  list('home-type', 'Type of home', [
    ['public-housing', 'Public Housing'],
    ['detached', 'Detached'],
    ['semi-detached', 'Semi - Detached'],
    ['row', 'Row'],
    ['apartment', 'Apartment'],
    ['other', 'Other'],
  ]),
  list('home-inventory-result', 'Inventory result', [
    ['meets', 'Home Meets Basic Health And Sanitation Needs'],
    ['cannot-meet', 'Home Cannot Meet Basic Health/Sanitation Standards.'],
    ['does-not-meet', 'Home Does Not Meet Basic Health/Sanitation Standards.'],
  ]),
  list('placement-entry-type', 'Entry type', [
    ['entry', 'New entry'],
    ['exit', 'Exit'],
  ]),
] as const;
