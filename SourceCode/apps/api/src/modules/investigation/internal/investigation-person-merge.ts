import { personMergeProvider } from '../../person/person.api.js';

/**
 * Increment 158 (F5, person merge): a merged person on a CPS case the survivor is already on leaves
 * the case (the participant is retired, its roles join the survivor's); assessments, contacts and
 * finding notices follow the survivor.
 */
export const InvestigationPersonMerge = personMergeProvider('investigation', [
  {
    table: 'investigation.participant',
    column: 'person_id',
    label: 'case participant',
    softDelete: true,
    sameAs: ['investigation_id'],
    unionArrays: ['roles'],
  },
  { table: 'investigation.assessment', column: 'child_person_id', label: 'assessment', softDelete: true },
  {
    table: 'investigation.assessment',
    column: 'child_person_ids',
    label: 'assessment',
    array: true,
    softDelete: true,
  },
  { table: 'investigation.contact', column: 'participant_person_ids', label: 'contact', array: true },
  { table: 'investigation.contact', column: 'subject_person_ids', label: 'contact', array: true },
  { table: 'investigation.finding_notice', column: 'person_id', label: 'finding notice' },
  // Increment 172: the named maltreator an unnamed person card replaced, and the card itself.
  {
    table: 'investigation.allegation_appeal',
    column: 'original_maltreator_person_id',
    label: 'expunged allegation',
  },
  { table: 'investigation.allegation_appeal', column: 'unnamed_person_id', label: 'expunged allegation' },
]);
