import { personMergeProvider } from '../../person/person.api.js';

/** Increment 158 (F5, person merge): the child of an IV-E determination. */
export const EligibilityPersonMerge = personMergeProvider('eligibility', [
  { table: 'eligibility.ive_determination', column: 'child_person_id', label: 'IV-E determination' },
  // Increment 171: adoption and guardianship assistance determinations.
  {
    table: 'eligibility.assistance_determination',
    column: 'child_person_id',
    label: 'IV-E assistance determination',
  },
  {
    table: 'eligibility.assistance_determination',
    column: 'bio_child_person_id',
    label: 'IV-E assistance determination (birth record)',
  },
]);
