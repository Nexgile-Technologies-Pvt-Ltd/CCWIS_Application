import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Placement matching (MN RFP `mn-wf-placement-match`, FR4.63, FR4.158; increment 23): the child's
 * needs profile, and what each provider condition means for a placement. A blocking condition
 * without an exception stops the placement; one with an exception needs a reason the supervisor
 * sees when approving.
 */
export const PLACEMENT_NEEDS: FormDefinition = {
  key: 'casework.placement-needs',
  version: 1,
  sections: [
    {
      key: 'needs',
      label: 'Placement needs',
      fields: [
        { key: 'siblingsTogether', label: 'Place with brothers and sisters', type: 'checkbox' },
        { key: 'medical', label: 'Medical needs', type: 'textarea' },
        { key: 'behavioural', label: 'Behavioural or mental health needs', type: 'textarea' },
        { key: 'language', label: 'Language the child speaks at home', type: 'text' },
        { key: 'school', label: 'School to keep the child in', type: 'text' },
        { key: 'culture', label: 'Cultural, religious and tribal connections', type: 'textarea' },
        { key: 'preferences', label: 'What the child and family prefer', type: 'textarea' },
      ],
    },
  ],
};

/**
 * v2 (increment 250; spec part B, B6): the vacancy message and the two kinship conditions worded as
 * the source gives them. `{provider}` in a message is the provider's name. A kinship home takes only
 * the children the provider resource worker approved for it (the provider product sends the list).
 */
export const PLACEMENT_ELIGIBILITY: DecisionTable = {
  key: 'casework.placement-eligibility',
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['condition'],
  outputs: ['blocks', 'exceptionAllowed', 'message'],
  rules: [
    {
      id: 'suspended',
      when: [{ eq: 'licence-suspended' }],
      then: { blocks: true, exceptionAllowed: false, message: 'Licence suspended' },
    },
    {
      id: 'provisional',
      when: [{ eq: 'provisional-non-kin' }],
      then: {
        blocks: true,
        exceptionAllowed: true,
        message: 'Provisional licence: relatives only unless the supervisor approves an exception',
      },
    },
    // Selection is blocked when capacity is no longer available (FR4.63).
    {
      id: 'capacity',
      when: [{ eq: 'no-capacity' }],
      then: {
        blocks: true,
        exceptionAllowed: false,
        message:
          'Selected provider "{provider}" doesn\'t have enough vacancy to accommodate the child/children. Please check with the provider resource worker for any additional question',
      },
    },
    {
      id: 'kinship-not-approved',
      when: [{ eq: 'kinship-child-not-approved' }],
      then: {
        blocks: true,
        exceptionAllowed: false,
        message:
          'This is a Kinship Provider, and the child you have selected is not approved to be placed here. Please search again and select a different provider.',
      },
    },
    {
      id: 'kinship-no-children',
      when: [{ eq: 'kinship-no-children' }],
      then: {
        blocks: true,
        exceptionAllowed: false,
        message:
          'No child records found. Please contact Provider resource worker to assign appropriate children for Kinship specific placement.',
      },
    },
  ],
};

export const PLACEMENT_MATCHING_FORMS = [PLACEMENT_NEEDS] as const;
export const PLACEMENT_MATCHING_RULES = [PLACEMENT_ELIGIBILITY] as const;

/**
 * Increment 189 (OOH-28; FD 15 ¶171-177, MAP r236-251): the CJAMS Search Provider lists. Public or
 * Private is from the source; the child characteristics (picklist 43) and the bundled placement
 * services are not listed in the sources, so these values are PLACEHOLDERS (Q189-2) for the agency
 * to replace. The provider product sends each provider's values (provider read model).
 */
export const PLACEMENT_SEARCH_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'provider-sector',
    label: 'Public or private provider',
    values: [
      { key: 'public', label: 'Public' },
      { key: 'private', label: 'Private' },
    ],
  },
  {
    key: 'placement-child-characteristic',
    label: 'Child characteristics',
    values: [
      { key: 'medically-fragile', label: 'Medically fragile' },
      { key: 'developmental-disability', label: 'Developmental disability' },
      { key: 'behavioral-needs', label: 'Behavioral needs' },
      { key: 'sibling-group', label: 'Sibling group' },
      { key: 'pregnant-parenting', label: 'Pregnant or parenting youth' },
    ],
  },
  {
    key: 'bundled-placement-service',
    label: 'Bundled placement services',
    values: [
      { key: 'treatment-foster-care', label: 'Treatment foster care' },
      { key: 'respite', label: 'Respite care' },
      { key: 'therapeutic-services', label: 'Therapeutic services' },
    ],
  },
];
