import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Which provider types are kinship homes (increment 67, Q56-1). "Kin" is an attribute of the home
 * that comes from the provider product (its provider type), not a choice the worker makes: placement
 * matching ranks kin homes first, and AFCARS (e)(8) reports the child's relationship from it.
 */
export const PROVIDER_KINSHIP: DecisionTable = {
  key: 'provider.kinship',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['type'],
  outputs: ['kin'],
  rules: [
    { id: 'kin-home', when: [{ eq: 'kin-home' }], then: { kin: true } },
    { id: 'other', when: [{ any: true }], then: { kin: false } },
  ],
};

/**
 * The provider interface's system identity (increment 67, Q56-2): a service account in the identity
 * provider with only these permissions. It keeps provider records and households in step with the
 * provider product and the licensing system of record (D-7).
 */
export const PROVIDER_INTERFACE_ROLE = 'provider-interface';
export const PROVIDER_INTERFACE_GRANTS: readonly [string, 'read' | 'use' | 'full'][] = [
  ['provider.provider.sync', 'use'],
  ['provider.household.use', 'use'],
];

export const PROVIDER_RULES = [PROVIDER_KINSHIP] as const;

/**
 * Increment 250 (spec part B, B6: the PROVIDER CATEGORY column of the Search Provider results). The
 * provider product sends each provider's category. The source shows the column but not its values,
 * so these are PLACEHOLDERS (Q250-1) for the agency to replace.
 */
export const PROVIDER_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'placement-provider-category',
    label: 'Provider category',
    values: [
      { key: 'resource-home', label: 'Resource home' },
      { key: 'kinship-home', label: 'Kinship home' },
      { key: 'treatment-foster-home', label: 'Treatment foster home' },
      { key: 'group-care', label: 'Group care' },
      { key: 'residential-treatment', label: 'Residential treatment' },
      { key: 'independent-living', label: 'Independent living' },
    ],
  },
];
