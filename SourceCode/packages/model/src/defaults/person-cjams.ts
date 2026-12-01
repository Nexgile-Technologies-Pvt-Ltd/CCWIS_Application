import type { Condition, DecisionTable } from '@ccwis/engine-rules';

const ANY: Condition = { any: true };

/**
 * Person record parity with CJAMS (increment 88; CJAMS training videos, person profile, relationship
 * and program assignment screens). Value lists not shown in the videos are the product's defaults;
 * agencies change them through configuration.
 */

/** Relationship type, how the other person sees it (A is <type> of B, so B is <inverse> of A). */
const RELATIONSHIPS: readonly [key: string, label: string, inverse: string, female: string, male: string][] =
  [
    ['parent', 'Parent', 'child', 'Mother', 'Father'],
    // CPS-004 (client defects 2026-11): Biological parent and Biological child no longer take a
    // gendered label from the person's recorded sex; the worker chooses the gendered type explicitly.
    ['biological-parent', 'Biological parent', 'biological-child', 'Biological parent', 'Biological parent'],
    ['biological-mother', 'Biological mother', 'biological-child', 'Biological mother', 'Biological mother'],
    ['biological-father', 'Biological father', 'biological-child', 'Biological father', 'Biological father'],
    ['adoptive-parent', 'Adoptive parent', 'adoptive-child', 'Adoptive mother', 'Adoptive father'],
    ['step-parent', 'Step-parent', 'step-child', 'Stepmother', 'Stepfather'],
    ['child', 'Child', 'parent', 'Daughter', 'Son'],
    ['biological-child', 'Biological child', 'biological-parent', 'Biological child', 'Biological child'],
    [
      'biological-daughter',
      'Biological daughter',
      'biological-parent',
      'Biological daughter',
      'Biological daughter',
    ],
    ['biological-son', 'Biological son', 'biological-parent', 'Biological son', 'Biological son'],
    ['adoptive-child', 'Adoptive child', 'adoptive-parent', 'Adoptive daughter', 'Adoptive son'],
    ['step-child', 'Stepchild', 'step-parent', 'Stepdaughter', 'Stepson'],
    ['sibling', 'Sibling', 'sibling', 'Sister', 'Brother'],
    ['half-sibling', 'Half-sibling', 'half-sibling', 'Half-sister', 'Half-brother'],
    ['step-sibling', 'Step-sibling', 'step-sibling', 'Stepsister', 'Stepbrother'],
    ['grandparent', 'Grandparent', 'grandchild', 'Grandmother', 'Grandfather'],
    ['grandchild', 'Grandchild', 'grandparent', 'Granddaughter', 'Grandson'],
    ['aunt-uncle', 'Aunt or uncle', 'niece-nephew', 'Aunt', 'Uncle'],
    ['niece-nephew', 'Niece or nephew', 'aunt-uncle', 'Niece', 'Nephew'],
    ['cousin', 'Cousin', 'cousin', 'Cousin', 'Cousin'],
    ['spouse', 'Spouse', 'spouse', 'Wife', 'Husband'],
    ['partner', 'Partner', 'partner', 'Partner', 'Partner'],
    ['parent-partner', "Parent's partner", 'partner-child', "Parent's partner", "Parent's partner"],
    ['partner-child', "Partner's child", 'parent-partner', "Partner's daughter", "Partner's son"],
    ['legal-guardian', 'Legal guardian', 'ward', 'Legal guardian', 'Legal guardian'],
    ['ward', 'Ward', 'legal-guardian', 'Ward', 'Ward'],
    ['other-relative', 'Other relative', 'other-relative', 'Other relative', 'Other relative'],
    ['caregiver', 'Non-relative caregiver', 'cared-for', 'Non-relative caregiver', 'Non-relative caregiver'],
    ['cared-for', 'Cared for by', 'caregiver', 'Cared for by', 'Cared for by'],
    ['other', 'Other', 'other', 'Other', 'Other'],
  ];

/** The relationship-type values (increment 88 adds biological, adoptive and step variants). */
export const RELATIONSHIP_TYPE_VALUES = RELATIONSHIPS.map(([key, label]) => ({ key, label }));

/** B is <inverse> of A when A is <type> of B (CJAMS fills the reverse relationship in). */
export const RELATIONSHIP_INVERSE: DecisionTable = {
  key: 'person.relationship-inverse',
  // v2 (CPS-004): the explicit biological mother, father, daughter and son.
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['type'],
  outputs: ['inverse'],
  rules: [
    ...RELATIONSHIPS.map(([key, , inverse]) => ({ id: key, when: [{ eq: key }], then: { inverse } })),
    { id: 'unknown', when: [ANY], then: { inverse: 'other' } },
  ],
};

/** The label for a relationship by the person's sex (CJAMS shows "Biological mother", "Brother"). */
export const RELATIONSHIP_LABEL: DecisionTable = {
  key: 'person.relationship-label',
  // v3 (CPS-004): biological parent and child are not gendered from the recorded sex.
  version: 3,
  hitPolicy: 'FIRST',
  inputs: ['type', 'sex'],
  outputs: ['label'],
  rules: [
    ...RELATIONSHIPS.flatMap(([key, label, , female, male]) => [
      // Increment 114: the sex code table's keys are f and m (person.ts); version 1 matched only
      // 'female' and 'male', so gendered labels never showed.
      { id: `${key}-f`, when: [{ eq: key }, { in: ['f', 'female'] }], then: { label: female } },
      { id: `${key}-m`, when: [{ eq: key }, { in: ['m', 'male'] }], then: { label: male } },
      { id: key, when: [{ eq: key }, ANY], then: { label } },
    ]),
    { id: 'unknown', when: [ANY, ANY], then: { label: 'Related' } },
  ],
};

export const PERSON_CJAMS_RULES = [RELATIONSHIP_INVERSE, RELATIONSHIP_LABEL] as const;

/** Same shape as CodeTableDefault (declared here to avoid an import cycle with cps-ir.code-tables). */
export const PERSON_CJAMS_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  {
    key: 'marital-status',
    label: 'Marital status',
    values: [
      { key: 'single', label: 'Single (never married)' },
      { key: 'married', label: 'Married' },
      { key: 'separated', label: 'Separated' },
      { key: 'divorced', label: 'Divorced' },
      { key: 'widowed', label: 'Widowed' },
      { key: 'domestic-partnership', label: 'Domestic partnership' },
      { key: 'unknown', label: 'Unknown' },
    ],
  },
  {
    key: 'yes-no-unknown',
    label: 'Yes, no or unknown',
    values: [
      { key: 'yes', label: 'Yes' },
      { key: 'no', label: 'No' },
      { key: 'unknown', label: 'Unknown' },
    ],
  },
  {
    // CJAMS person profile: four worker-safety questions, each with a reason.
    key: 'worker-safety-question',
    label: 'Worker safety question',
    values: [
      { key: 'danger-to-self', label: 'Danger to self' },
      { key: 'mentally-impaired', label: 'Appears mentally impaired' },
      { key: 'danger-to-worker', label: 'Danger to worker' },
      { key: 'mental-illness-signs', label: 'Signs of mental illness' },
    ],
  },
  {
    key: 'program-end-reason',
    label: 'Reason a program assignment ended',
    values: [
      { key: 'case-closed', label: 'Case closed' },
      { key: 'moved-program', label: 'Moved to another program' },
      { key: 'left-household', label: 'Left the household' },
      { key: 'services-completed', label: 'Services completed' },
      { key: 'entered-in-error', label: 'Entered in error' },
      // Increment 266: the out-of-home program ends with an approved permanent placement exit.
      { key: 'exited-care', label: 'Child left out-of-home care' },
      { key: 'other', label: 'Other' },
    ],
  },
];

/** Roles CJAMS lists for a person on an intake (increment 88), added to participant-role. */
export const CJAMS_PARTICIPANT_ROLES = [
  { key: 'initial-contact-caregiver', label: 'Initial contact caregiver' },
  { key: 'requestor', label: 'Requestor' },
  { key: 'child-day-care-provider', label: 'Child day care provider' },
  { key: 'conservator', label: 'Conservator' },
  { key: 'court-therapist', label: 'Court therapist' },
  { key: 'decision-maker', label: 'Decision maker' },
  { key: 'enhanced-aftercare-recipient', label: 'Enhanced aftercare recipient' },
  // Increment 149 (video 1 f0241, video 3 f0226): the rest of the CJAMS Role list seen open.
  { key: 'other-child', label: 'Other child' },
  { key: 'other-child-not-in-household', label: 'Other child (not in household)' },
  { key: 'private-adoptive-child', label: 'Private adoptive child' },
  { key: 'provider', label: 'Provider' },
  { key: 'relative', label: 'Relative' },
] as const;

/** CJAMS program sub areas (CPS pathways and in-home services), added to sub-program-area. */
export const CJAMS_SUB_PROGRAM_AREAS = [
  { key: 'cps-ir', label: 'Investigative response' },
  { key: 'cps-ar', label: 'Alternative response' },
  { key: 'cps-roh', label: 'Risk of harm' },
  { key: 'consolidated-services', label: 'Consolidated services' },
  { key: 'continuing-protective-services', label: 'Continuing protective services' },
  { key: 'intensive-family-services', label: 'Intensive family services' },
  // Increment 143: labels as the Add Program Assignment list shows them (video 3 f0071).
  { key: 'interagency-family-preservation', label: 'Interagency family preservation services' },
  { key: 'kinship-navigator-services', label: 'Kinship navigator' },
  // Increment 173 (CJAMS SEN document: the SEN flag turns Historic when this assignment ends).
  { key: 'services-to-family-and-children', label: 'Services to Families with Children - Intake' },
] as const;
