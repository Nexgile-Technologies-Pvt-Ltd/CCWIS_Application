import { personMergeProvider, type RepointSpec } from '../../person/person.api.js';

const t = (table: string) => `casework.${table}`;
const child = (table: string, label: string, extra: Partial<RepointSpec> = {}): RepointSpec => ({
  table: t(table),
  column: 'child_person_id',
  label,
  ...extra,
});
const ids = (table: string, column: string, label: string, softDelete = false): RepointSpec => ({
  table: t(table),
  column,
  label,
  array: true,
  softDelete,
});

/**
 * Increment 158 (F5, person merge): casework's person columns. A merged person's case membership on
 * a case the survivor is already on is retired (its roles join the survivor's); a removal episode,
 * permanency plan, plan of safe care or plan candidacy the survivor already has for the same case
 * and number refuses the merge (a unique record per child).
 */
export const CASEWORK_MERGE_SPECS: readonly RepointSpec[] = [
  {
    table: t('case_member'),
    column: 'person_id',
    label: 'case membership',
    softDelete: true,
    sameAs: ['case_id'],
    unionArrays: ['roles'],
  },
  // Increment 190 (ROH-27): the person a quick person card was completed as.
  { table: t('case_quick_person'), column: 'person_id', label: 'quick person card' },
  child('removal_episode', 'removal episode', { uniqueWith: ['case_id', 'episode_no'] }),
  // Increment 176: the caregivers a child was removed from, and the living arrangement's people.
  { table: t('removal_episode'), column: 'removed_from_primary_person_id', label: 'removal (caregiver)' },
  { table: t('removal_episode'), column: 'removed_from_secondary_person_id', label: 'removal (caregiver)' },
  child('living_arrangement', 'living arrangement'),
  { table: t('living_arrangement'), column: 'primary_caregiver_person_id', label: 'living arrangement' },
  { table: t('living_arrangement'), column: 'secondary_caregiver_person_id', label: 'living arrangement' },
  child('permanency_plan', 'permanency plan', { uniqueWith: ['case_id', 'version_no'] }),
  // Increment 235 (B10): the parents named on the permanency plan.
  { table: t('permanency_plan'), column: 'parent1_person_id', label: 'permanency plan (parent)' },
  { table: t('permanency_plan'), column: 'parent2_person_id', label: 'permanency plan (parent)' },
  // Increments 239 and 240: one case plan per child, one transition plan per youth, per version.
  child('case_plan', 'case plan', { uniqueWith: ['case_id', 'version_no'] }),
  {
    table: t('transition_plan'),
    column: 'youth_person_id',
    label: 'transition plan',
    uniqueWith: ['case_id', 'version_no'],
  },
  // Increment 229 (B7): the health passport given to a placement's or living arrangement's caregiver.
  child('health_passport', 'health passport'),
  child('safe_care_plan', 'plan of safe care', { uniqueWith: ['case_id', 'version_no'] }),
  child('plan_candidacy', 'service plan candidacy', { uniqueWith: ['plan_id'] }),
  child('adoption', 'adoption'),
  { table: t('adoption'), column: 'new_person_id', label: 'adoption (new identity)' },
  // Increment 281: the person recorded for an unknown parent on the adoption record.
  { table: t('adoption'), column: 'unknown_parent_person_id', label: 'adoption (unknown parent)' },
  child('case_assessment', 'assessment'),
  ids('case_assessment', 'child_person_ids', 'assessment'),
  ids('case_contact', 'participant_person_ids', 'contact'),
  ids('case_contact', 'subject_person_ids', 'contact'),
  { table: t('credit_check'), column: 'person_id', label: 'credit check' },
  child('guardianship', 'guardianship'),
  child('placement_plan', 'placement plan'),
  child('visitation_plan', 'visitation plan', { softDelete: true }),
  // Increment 237: the people a visitation plan covers.
  ids('visitation_plan', 'person_ids', 'visitation plan', true),
  // plan_item.parent_id is the parent item, not a person.
  { table: t('plan_item'), column: 'responsible_person_id', label: 'plan item', softDelete: true },
  ids('plan_item', 'beneficiary_person_ids', 'plan item', true),
  { table: t('plan_signature'), column: 'person_id', label: 'plan signature', softDelete: true },
  ids('service_agreement', 'family_member_ids', 'service agreement'),
  ids('service_agreement', 'collateral_ids', 'service agreement'),
  ids('service_log', 'person_ids', 'service log', true),
  ids('service_plan', 'beneficiary_person_ids', 'service plan', true),
];

export const CaseworkPersonMerge = personMergeProvider('casework', CASEWORK_MERGE_SPECS);
