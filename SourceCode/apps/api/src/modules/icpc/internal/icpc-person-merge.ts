import { personMergeProvider } from '../../person/person.api.js';

/** Increment 158 (F5, person merge): the child of an outgoing and an incoming ICPC request. */
export const IcpcPersonMerge = personMergeProvider('icpc', [
  { table: 'icpc.icpc_request', column: 'child_person_id', label: 'ICPC request' },
  { table: 'icpc.icpc_incoming', column: 'person_id', label: 'incoming ICPC request' },
]);
