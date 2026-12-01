import { personMergeProvider } from '../../person/person.api.js';

/** Increment 250: the children assigned to a kinship provider (soft-deleted rows stay as history). */
export const ProviderPersonMerge = personMergeProvider('provider', [
  {
    table: 'provider.provider_ref',
    column: 'kinship_child_person_ids',
    label: 'kinship provider',
    array: true,
    softDelete: true,
  },
]);
