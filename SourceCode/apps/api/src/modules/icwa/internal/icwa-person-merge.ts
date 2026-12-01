import { personMergeProvider } from '../../person/person.api.js';

const child = (table: string, label: string, softDelete = false) => ({
  table: `icwa.${table}`,
  column: 'child_person_id',
  label,
  softDelete,
});

/**
 * Increment 158 (F5, person merge): the child of every ICWA record (25 U.S.C. 1912 notices, tribal
 * affiliations, determinations, transfers). Both children's ICWA history then reads as one.
 */
export const IcwaPersonMerge = personMergeProvider('icwa', [
  child('inquiry', 'ICWA inquiry', true),
  child('tribal_affiliation', 'tribal affiliation'),
  child('notice', 'ICWA notice'),
  child('early_notice', 'early notice'),
  child('determination', 'ICWA determination'),
  child('jurisdiction_transfer', 'jurisdiction transfer'),
  child('tribal_disclosure', 'tribal disclosure'),
  // Increment 179 (MIFPA court records).
  child('active_effort_period', 'active efforts period'),
  child('active_effort', 'active effort'),
  child('placement_preference', 'placement preference'),
  child('expert_witness', 'expert witness'),
  child('emergency_proceeding', 'emergency proceeding'),
  child('transfer_review', 'transfer review'),
  child('voluntary_consent', 'voluntary consent'),
  {
    table: 'icwa.voluntary_consent',
    column: 'consenting_person_id',
    label: 'voluntary consent (consenting parent)',
    softDelete: false,
  },
]);
