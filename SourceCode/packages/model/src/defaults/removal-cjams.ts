import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { PLACEMENT_EXIT_TYPE } from './placement-exit.js';
import { REMOVAL_B4_CODE_TABLES, REMOVAL_B4_RULES } from './removal-b4.js';

// Increment 266: the exit types moved to placement-exit.ts; still exported from here.
export { PLACEMENT_EXIT_TYPE };

/**
 * Increment 176: the CJAMS Child Removal, Add Provider placement, Placement Exit and Living
 * Arrangement forms (FD 15; screen-to-column mapping r127-260; Stage 3 suites). Lists the sources
 * give are copied as given; lists they do not give are PLACEHOLDERS (marked so in the comment of
 * each table) for the agency to replace (questions Q176-1 to Q176-6 in docs/briefs/increment-176.md).
 */
const list = (
  key: string,
  label: string,
  values: readonly (readonly [string, string])[],
): CodeTableDefault => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

/**
 * The 33 CJAMS circumstances at removal (MAP r139-171, alphabetical as CJAMS shows them), each
 * answered Applies or Does not Apply. Keys kept from the earlier list keep their AFCARS mapping;
 * "Child's disability" and "Caretaker unable to cope" are retired (no single federal circumstance).
 */
export const REMOVAL_CIRCUMSTANCES: readonly (readonly [string, string])[] = [
  ['abandonment', 'Abandonment'],
  ['parent-alcohol', "Caretaker's Alcohol Use"],
  ['parent-drug', "Caretaker's Drug Use"],
  ['caretaker-impairment-cognitive', "Caretaker's Significant Impairment-Cognitive"],
  ['caretaker-impairment-physical', "Caretaker's Significant Impairment-Physical/Emotional"],
  ['child-alcohol', 'Child Alcohol Use'],
  ['child-behaviour', 'Child Behavior Problem'],
  ['child-drug', 'Child Drug Use'],
  ['child-requested-placement', 'Child Requested Placement'],
  ['parent-death', 'Death of Caretaker'],
  ['diagnosed-condition', 'Diagnosed Condition'],
  ['domestic-violence', 'Domestic Violence'],
  ['failure-to-return', 'Failure to Return'],
  [
    'family-conflict-sogie',
    "Family Conflict Related to Child's Sexual Orientation, Gender Identity, or Gender Expression",
  ],
  ['homelessness', 'Homelessness'],
  ['inadequate-access-mental-health', 'Inadequate Access to Mental Health Services'],
  ['inadequate-access-medical', 'Inadequate Access to Medical Services'],
  ['inadequate-housing', 'Inadequate Housing'],
  ['parent-incarceration', 'Incarceration of Caretaker'],
  ['medical-neglect', 'Medical Neglect'],
  ['neglect', 'Neglect'],
  ['parental-immigration', 'Parental Immigration Detainment or Deportation'],
  ['physical-abuse', 'Physical Abuse'],
  ['prenatal-alcohol', 'Prenatal Alcohol Exposure'],
  ['prenatal-drug', 'Prenatal Drug Exposure'],
  ['psychological-abuse', 'Psychological or Emotional Abuse'],
  ['public-agency-ive', 'Public Agency Title IV-E Agreement'],
  ['runaway', 'Runaway'],
  // Increment 242 (B4): Sex Trafficking comes before Sexual Abuse, as the walkthrough video shows.
  ['sex-trafficking', 'Sex Trafficking'],
  ['sexual-abuse', 'Sexual Abuse'],
  ['tribal-ive', 'Tribal Title IV-E Agreement'],
  ['relinquishment', 'Voluntary Relinquishment for Adoption'],
  ['whereabouts-unknown', 'Whereabouts Unknown'],
];

export const REMOVAL_CJAMS_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'removal-reason',
    label: 'Circumstance at removal',
    values: REMOVAL_CIRCUMSTANCES.map(([key, label]) => ({ key, label, federalMapping: { afcars: key } })),
  },
  // Increment 242 (B4): "Where is the child going to be placed on entry?". The first six are the
  // walkthrough video's list word for word; the video's list goes on ("…"), so the rest are
  // PLACEHOLDERS for the agency to confirm. Keys of the earlier placeholder list are kept where the
  // meaning is the same, so removals already recorded keep their value.
  list('placement-on-entry', 'Where the child is placed on entry', [
    ['adult-correctional', 'Adult Correctional Facility'],
    ['foster-home', 'Agency Foster Home'],
    ['detention', 'Detention'],
    ['group-home', 'Group Home'],
    ['kinship-home', 'Kinship Home (Relative or "Fictive Kin")'],
    ['hospital', 'Medical Hospital'],
    ['psychiatric-hospital', 'Psychiatric Hospital'],
    ['residential', 'Residential Treatment Center'],
    ['shelter', 'Shelter'],
    ['other', 'Other'],
  ]),
  // PLACEHOLDER (Q176-1): CJAMS Factors at Removal (removalreasontype). Increment 242 (B4): Factors at
  // Removal is free text on the form (`efforts.factors`); this list stays for removals recorded before.
  list('removal-factor', 'Factors at removal', [
    ['imminent-risk', 'Imminent risk of harm'],
    ['no-caregiver', 'No caregiver available'],
    ['court-order', 'Court order'],
    ['other', 'Other'],
  ]),
  // Increment 242 (B4): "Reasonable efforts made to prevent child removal*", a multi-select. The first
  // six are the video's words; the video's list goes on ("…"), so the next five are PLACEHOLDERS for
  // the agency to confirm. The two statements at the end are the video's words; whether one asks
  // "Reason for not making reasonable efforts*" is `casework.reasonable-efforts-reason`.
  list('reasonable-efforts', 'Reasonable efforts made to prevent removal', [
    ['child-care', 'Child Care'],
    ['child-oriented-activity', 'Child Oriented Activity'],
    ['chore-services', 'Chore Services'],
    ['day-care', 'Day Care'],
    ['domestic-violence-services', 'Domestic Violence Services'],
    ['emergency-assistance', 'Emergency Assistance'],
    ['family-preservation', 'Family Preservation Services'],
    ['mental-health-services', 'Mental Health Services'],
    ['relative-search', 'Relative Search'],
    ['safety-plan', 'Safety Plan'],
    ['substance-use-services', 'Substance Use Services'],
    [
      'emergency-reasonable',
      'Due to an alleged emergency situation, removal from the home is reasonable under the circumstances',
    ],
    [
      'emergent-no-efforts',
      'Due to the Emergent Nature of the Situation, Reasonable Efforts could not be made',
    ],
  ]),
  // Increment 242 (B4): the no-efforts reasons, the diagnosed answers and the form text.
  ...REMOVAL_B4_CODE_TABLES,
  // MAP r214 gives the full list.
  list('shelter-completed-by', 'Shelter authorization completed by', [
    ['manual', 'Uploaded Manually'],
    ['system', 'Uploaded via System'],
  ]),
  // PLACEHOLDERS (Q176-1): MAP r210-211 Personal Hygiene and Special Needs drop-downs.
  list('disability-hygiene', 'Personal hygiene', [
    ['independent', 'Independent'],
    ['needs-help', 'Needs some help'],
    ['dependent', 'Dependent'],
  ]),
  list('disability-special-needs', 'Special needs', [
    ['none', 'None'],
    ['medical', 'Medical'],
    ['behavioral', 'Behavioral'],
    ['educational', 'Educational'],
  ]),
  // Values seen in FD 15 ¶181 and the suites; the rest PLACEHOLDERS (Q176-2). CJAMS takes them from
  // the provider's service list (MAP r242).
  list('placement-structure', 'Placement structure', [
    ['regular-foster-care', 'Regular Foster Care'],
    ['relative-foster-care', 'Relative Foster Care'],
    // Demo validation (video 15, OOH-28 and OOH-29): the structures the walkthrough names.
    ['agency-foster-home', 'Agency Foster Home'],
    ['emergency-foster-care', 'Emergency Foster Care'],
    ['pre-finalized-adoptive-home', 'Pre-Finalized Adoptive Home'],
    ['group-home', 'Group Home'],
    ['residential-treatment', 'Residential Treatment'],
    ['qualified-residential', 'Qualified Residential Treatment Program'],
    ['independent-living', 'Supervised Independent Living'],
    ['trial-home-visit', 'Trial Home Visit'],
  ]),
  // "Relative" and "Non-Relative" are seen (img9); Q176-2 asks for the full list.
  list('placement-relationship', 'Relationship to the child', [
    ['relative', 'Relative'],
    ['non-relative', 'Non-Relative'],
  ]),
  // PLACEHOLDER (Q176-2): Reason for Decline.
  list('placement-decline-reason', 'Reason for decline', [
    ['no-capacity', 'No space available'],
    ['not-a-match', "Cannot meet the child's needs"],
    ['provider-declined', 'Provider declined'],
    ['other', 'Other'],
  ]),
  // Increment 266 (GAP2-31 narration: "three options"): exit to change the placement, exit only to
  // change the placement structure, and permanently leaving custody and care.
  list('placement-exit-type', 'Exit type', [
    ['change-of-placement', 'Change of Placement'],
    ['change-of-structure', 'Change of placement structure only'],
    ['permanently-leaving', 'Permanently Leaving Custody & Care'],
  ]),
  // "Adoption Non-relative" (ADP4-11), "Guardianship Relative" (GAP2-31) and "Reunify with Parent or
  // legal guardian" (GAP4-27) are seen; increment 266 words them generically. The rest PLACEHOLDERS
  // (Q176-3). Which reasons each exit type offers: `casework.placement-exit-type` (`reasons`).
  list('placement-exit-reason', 'Reason for exit', [
    ['adoption-non-relative', 'Adoption – non-relative'],
    ['adoption-relative', 'Adoption – relative'],
    ['reunification', 'Reunify with parent or legal guardian'],
    ['custody-guardianship-relative', 'Guardianship – relative'],
    ['custody-guardianship-non-relative', 'Guardianship – non-relative'],
    ['living-with-relatives', 'Living with other relatives'],
    ['emancipation', 'Emancipation'],
    ['transfer', 'Transfer to another agency'],
    ['runaway', 'Runaway'],
    ['death', 'Death of the child'],
    ['provider-request', 'Provider requested the move'],
    ['child-needs', "Move to meet the child's needs"],
    // Increment 266: the exit that only changes the placement structure (e.g. to a guardianship one).
    ['structure-change', 'Placement structure changed'],
    ['other', 'Other'],
  ]),
  // The pop-up after a placement or living arrangement is recorded (FD 15 img9, img28): content.
  list('placement-reminder', 'After a placement: record these if they apply', [
    ['court-order', 'Court order upload'],
    ['family-meeting', 'Family involvement meeting notes'],
    ['health-history', 'Health history updates for the child/children'],
    ['safety-checks', 'Physical safety checks and reports upload'],
    ['best-interest', 'Best interest determination assessment'],
    ['transportation', 'Transportation plan'],
  ]),
  // PLACEHOLDER (Q176-4): the living arrangement Relationship to Child list.
  list('living-arrangement-relationship', 'Relationship to the child', [
    ['mother', 'Mother'],
    ['father', 'Father'],
    ['grandparent', 'Grandparent'],
    ['aunt-uncle', 'Aunt or uncle'],
    ['sibling', 'Sibling'],
    ['other-relative', 'Other relative'],
    ['fictive-kin', 'Fictive kin'],
    ['non-relative', 'Non-relative'],
  ]),
  // "Allergic Reaction" is seen (FD 15 img20); the rest PLACEHOLDERS (Q176-4).
  list('hospitalization-reason', 'Reason for hospitalization', [
    ['allergic-reaction', 'Allergic Reaction'],
    ['injury', 'Injury'],
    ['illness', 'Illness'],
    ['mental-health-crisis', 'Mental health crisis'],
    ['surgery', 'Surgery'],
    ['other', 'Other'],
  ]),
  // The first is seen (FD 15 img20); the rest PLACEHOLDERS (Q176-4).
  list('overstay-reason', 'Reason for overstay', [
    ['unable-to-return', 'Unable to return to previous caregiver or placement provider'],
    ['no-placement', 'No placement available'],
    ['other', 'Other'],
  ]),
];

/**
 * The Removal Start Date Checklist (FD 15 ¶118-119, img24; S-GAP r50; S-ADP r144), checked when
 * the removal goes to the supervisor. v2 (increment 226; Q-2, answered by the walkthrough videos):
 * all four items block Send for approval, as in the reference system ("All unchecked items must be
 * completed for removal start date to be saved"). A draft still saves with any item unmet: the
 * checks are guards on the submit transition only. An agency that records emergency removals
 * before the court's custody order sets `blocking: false` on an item to make it advice (Q176-5).
 *
 * v3 (increment 242, B4): the pop-up's wording and order are the table's, word for word from the
 * walkthrough video: custody, age, citizenship, birth date (`order`, ascending). The screen shows
 * `label` as it is; the web no longer keeps its own wording.
 */
export const REMOVAL_START_CHECKLIST: DecisionTable = {
  key: 'casework.removal-start-checklist',
  version: 3,
  hitPolicy: 'FIRST',
  inputs: ['check'],
  outputs: ['blocking', 'label', 'order'],
  rules: [
    {
      id: 'legal-custody',
      when: [{ eq: 'legal-custody' }],
      then: { blocking: true, label: 'child has an active legal custody record', order: 1 },
    },
    {
      id: 'under-18',
      when: [{ eq: 'under-18' }],
      then: { blocking: true, label: 'child is not over the age of 18', order: 2 },
    },
    {
      id: 'citizenship',
      when: [{ eq: 'citizenship' }],
      then: { blocking: true, label: 'Primary citizenship required', order: 3 },
    },
    {
      id: 'birth-date',
      when: [{ eq: 'birth-date' }],
      then: { blocking: true, label: 'birth date on or before removal date', order: 4 },
    },
    { id: 'other', when: [{ any: true }], then: { blocking: true, label: '', order: 99 } },
  ],
};

/**
 * On approval CJAMS opens the "Out Of Home Program" assignment for the child (FD 15 ¶152-154).
 * v2 (increment 266; GAP2-31, GAP4-27, ADP4-12): when the removal ends (an approved permanent
 * exit), the child's open assignment in `programArea` ends on the exit date with `endReason`
 * (code table `program-end-reason`). An agency that keeps the program open sets `programArea` ''.
 */
export const REMOVAL_PROGRAM: DecisionTable = {
  key: 'casework.removal-program',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['event'],
  outputs: ['programArea', 'subProgramArea', 'endReason'],
  rules: [
    {
      id: 'approved',
      when: [{ eq: 'removal-approved' }],
      then: { programArea: 'out-of-home', subProgramArea: '', endReason: '' },
    },
    {
      id: 'removal-ended',
      when: [{ eq: 'removal-ended' }],
      then: { programArea: 'out-of-home', subProgramArea: '', endReason: 'exited-care' },
    },
    { id: 'other', when: [{ any: true }], then: { programArea: '', subProgramArea: '', endReason: '' } },
  ],
};

/** The AFCARS exit reason (discharge-reason) the removal takes from a permanent placement exit. */
export const PLACEMENT_EXIT_REASON: DecisionTable = {
  key: 'casework.placement-exit-reason',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['reason'],
  outputs: ['dischargeReason'],
  rules: [
    ...(
      [
        ['adoption-non-relative', 'adoption'],
        ['adoption-relative', 'adoption'],
        ['reunification', 'reunification'],
        ['custody-guardianship-relative', 'guardianship'],
        ['custody-guardianship-non-relative', 'guardianship'],
        ['living-with-relatives', 'relative'],
        ['emancipation', 'emancipation'],
        ['transfer', 'transfer'],
        ['runaway', 'runaway'],
        ['death', 'death'],
      ] as const
    ).map(([reason, dischargeReason]) => ({
      id: reason,
      when: [{ eq: reason }],
      then: { dischargeReason },
    })),
    { id: 'other', when: [{ any: true }], then: { dischargeReason: '' } },
  ],
};

/** The AFCARS placement setting (placement-setting) a CJAMS placement structure stands for. */
export const PLACEMENT_STRUCTURE: DecisionTable = {
  key: 'casework.placement-structure',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['structure'],
  outputs: ['setting'],
  rules: [
    ...(
      [
        ['regular-foster-care', 'foster-family-non-relative'],
        ['relative-foster-care', 'foster-family-relative'],
        ['agency-foster-home', 'foster-family-non-relative'],
        ['emergency-foster-care', 'foster-family-non-relative'],
        ['pre-finalized-adoptive-home', 'pre-adoptive-home'],
        ['group-home', 'group-home-staff'],
        ['residential-treatment', 'residential-facility'],
        ['qualified-residential', 'qualified-residential'],
        ['independent-living', 'supervised-independent-living'],
        ['trial-home-visit', 'trial-home-visit'],
      ] as const
    ).map(([structure, setting]) => ({ id: structure, when: [{ eq: structure }], then: { setting } })),
    { id: 'other', when: [{ any: true }], then: { setting: '' } },
  ],
};

/**
 * Increment 226 (OOH-D-25; Q-4 confirmed): the read-only rate category of a placement, filled in
 * from the placement structure (itself one of the chosen provider's services), and whether its
 * board rate is paid per day or per month. The categories are PLACEHOLDERS for the agency's own
 * rate schedule; finance's board rate (`finance.board-rate`) can read `category`.
 */
export const PLACEMENT_RATE_CATEGORY: DecisionTable = {
  key: 'casework.placement-rate-category',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['structure'],
  outputs: ['category', 'label', 'period'],
  rules: [
    ...(
      [
        ['regular-foster-care', 'family-foster-care', 'Family foster care', 'day'],
        ['relative-foster-care', 'relative-foster-care', 'Relative foster care', 'day'],
        ['agency-foster-home', 'family-foster-care', 'Family foster care', 'day'],
        ['emergency-foster-care', 'emergency-foster-care', 'Emergency foster care', 'day'],
        ['pre-finalized-adoptive-home', 'pre-adoptive', 'Pre-adoptive home', 'day'],
        ['group-home', 'congregate-care', 'Congregate care', 'day'],
        ['residential-treatment', 'residential-treatment', 'Residential treatment', 'day'],
        ['qualified-residential', 'qualified-residential', 'Qualified residential treatment', 'day'],
        ['independent-living', 'independent-living', 'Supervised independent living', 'month'],
      ] as const
    ).map(([structure, category, label, period]) => ({
      id: structure,
      when: [{ eq: structure }],
      then: { category, label, period },
    })),
    // A trial home visit, and any structure the table does not name, has no board rate.
    { id: 'other', when: [{ any: true }], then: { category: '', label: '', period: '' } },
  ],
};

/**
 * Increment 226 (OOH-D-8, OOH-D-9): what a completed safety assessment's result means for a
 * removal: the recommendation on the child card, and whether it meets the removal's "unsafe
 * safety decision" prerequisite. The results are the safety templates' own keys.
 */
export const SAFETY_RECOMMENDATION: DecisionTable = {
  key: 'casework.safety-recommendation',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['result'],
  outputs: ['recommendation', 'label', 'unsafe'],
  rules: [
    {
      id: 'unsafe',
      when: [{ eq: 'unsafe' }],
      then: { recommendation: 'unsafe', label: 'Unsafe', unsafe: true },
    },
    ...['conditionally-safe-plan', 'conditionally-safe-staffing', 'conditionally-safe'].map((result) => ({
      id: result,
      when: [{ eq: result }],
      then: { recommendation: 'conditionally-safe', label: 'Conditionally safe', unsafe: false },
    })),
    { id: 'safe', when: [{ eq: 'safe' }], then: { recommendation: 'safe', label: 'Safe', unsafe: false } },
    // Any other result is not a safety recommendation.
    { id: 'other', when: [{ any: true }], then: { recommendation: '', label: '', unsafe: false } },
  ],
};

/**
 * Date guards on placements (S-GAP r94, r116; S-ADP r101): the exit cannot be after the adoption or
 * guardianship assistance agreement's start; a new placement cannot start on a day a guardianship or
 * adoption subsidy agreement in effect pays unless an approved suspension covers it. v2 (increment
 * 278, GAP4-4, GAP4-42; Q11): the row `start-after-suspension` is renamed `subsidy-overlap`.
 */
export const PLACEMENT_DATE_GUARDS: DecisionTable = {
  key: 'casework.placement-date-guards',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['guard'],
  outputs: ['applies'],
  rules: [
    { id: 'exit-before-agreement', when: [{ eq: 'exit-before-agreement' }], then: { applies: true } },
    { id: 'subsidy-overlap', when: [{ eq: 'subsidy-overlap' }], then: { applies: true } },
    { id: 'other', when: [{ any: true }], then: { applies: false } },
  ],
};

export const REMOVAL_CJAMS_RULES = [
  REMOVAL_START_CHECKLIST,
  REMOVAL_PROGRAM,
  PLACEMENT_EXIT_TYPE,
  PLACEMENT_EXIT_REASON,
  PLACEMENT_STRUCTURE,
  PLACEMENT_DATE_GUARDS,
  PLACEMENT_RATE_CATEGORY,
  SAFETY_RECOMMENDATION,
  ...REMOVAL_B4_RULES,
] as const;
