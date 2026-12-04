import { personMergeProvider } from '../../person/person.api.js';

/**
 * Person merge (increment 158): the child of a body diagram moves to the surviving person, and back
 * on an unmerge. The diagram's markers keep what was recorded; only the person it is about changes.
 */
export const MobilePersonMerge = personMergeProvider('mobile', [
  { table: 'mobile.body_diagram', column: 'child_person_id', label: 'body diagram' },
]);
