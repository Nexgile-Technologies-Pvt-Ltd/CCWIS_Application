import { personMergeProvider } from '../../person/person.api.js';

/**
 * Increment 158 (F5, person merge): a merged person on a report the survivor is already on leaves
 * the report (the participant is retired); its roles join the survivor's participant, and the
 * report's allegations and contacts that named the retired participant name the survivor's.
 */
export const IntakePersonMerge = personMergeProvider('intake', [
  {
    table: 'intake.report_participant',
    column: 'person_id',
    label: 'report participant',
    softDelete: true,
    sameAs: ['report_id'],
    unionArrays: ['roles'],
    dependents: [
      { table: 'intake.allegation', column: 'victim_participant_id' },
      { table: 'intake.allegation', column: 'maltreator_participant_id' },
      { table: 'intake.intake_contact', column: 'participant_ids', array: true },
    ],
  },
  { table: 'intake.quick_person', column: 'resolved_person_id', label: 'quick person', softDelete: true },
]);
