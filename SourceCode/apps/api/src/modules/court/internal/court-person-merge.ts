import { personMergeProvider } from '../../person/person.api.js';

/**
 * Increment 158 (F5, person merge): court's person columns. Parental rights are unique per child
 * and parent: when the survivor already has the same pair, the merge is refused.
 */
export const CourtPersonMerge = personMergeProvider('court', [
  { table: 'court.legal_action', column: 'child_person_id', label: 'legal action' },
  // Increment 189 (ADP-9): the other clients named on a petition.
  { table: 'court.legal_action', column: 'other_client_person_ids', label: 'legal action', array: true },
  { table: 'court.legal_custody', column: 'child_person_id', label: 'legal custody record' },
  // Increment 177: the custodian named on the record.
  { table: 'court.legal_custody', column: 'custodian_person_id', label: 'legal custody record' },
  // Increment 241: the client of a court case.
  { table: 'court.court_case', column: 'client_person_id', label: 'court case' },
  {
    table: 'court.parental_rights',
    column: 'child_person_id',
    label: 'parental rights record',
    uniqueWith: ['parent_person_id'],
  },
  {
    table: 'court.parental_rights',
    column: 'parent_person_id',
    label: 'parental rights record',
    uniqueWith: ['child_person_id'],
  },
]);
