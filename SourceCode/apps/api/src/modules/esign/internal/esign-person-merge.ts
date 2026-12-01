import { personMergeProvider } from '../../person/person.api.js';

/**
 * Increment 158 (F5, person merge): signers and the child of an envelope. A captured signature keeps
 * its typed name, image and hash; only the person it belongs to changes.
 */
export const EsignPersonMerge = personMergeProvider('esign', [
  { table: 'esign.signature', column: 'person_id', label: 'signature' },
  { table: 'esign.signature_envelope', column: 'child_person_id', label: 'signature envelope' },
]);
