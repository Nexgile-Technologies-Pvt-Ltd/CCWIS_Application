import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Person matching (ADR-0008; increment 127/128): the weights and thresholds of the master person
 * index, as agency settings instead of code (PR5). The values are the product defaults the matching
 * service used since increment 2; an agency (for example one that keys on a state client number)
 * changes them through a change package.
 *
 * Score = name × name-weight + date of birth × dob-weight (with a date of birth on both sides), or
 * name × name-only-factor (without). Name = family × family-weight + given × (1 − family-weight).
 */
export const PERSON_MATCHING: DecisionTable = {
  key: 'person.matching',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'family-weight', when: [{ eq: 'family-weight' }], then: { value: 0.55 } },
    { id: 'name-weight', when: [{ eq: 'name-weight' }], then: { value: 0.7 } },
    { id: 'dob-weight', when: [{ eq: 'dob-weight' }], then: { value: 0.3 } },
    { id: 'name-only-factor', when: [{ eq: 'name-only-factor' }], then: { value: 0.85 } },
    // A new person scoring at or above this against an existing one needs a recorded reason.
    { id: 'duplicate-threshold', when: [{ eq: 'duplicate-threshold' }], then: { value: 95 } },
    // Candidates below this are not offered.
    { id: 'candidate-floor', when: [{ eq: 'candidate-floor' }], then: { value: 50 } },
  ],
};

/**
 * Which identifier types (code table identifier-type) are a definite match when equal: a search
 * with such an identifier returns the person holding it at score 100, whatever the name. An agency
 * adds its own client number type (for example a departmental client number) and a row here.
 */
export const PERSON_MATCH_IDENTIFIERS: DecisionTable = {
  key: 'person.match-identifiers',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['type'],
  outputs: ['exactMatch'],
  rules: [
    { id: 'ssn', when: [{ eq: 'ssn' }], then: { exactMatch: true } },
    { id: 'medicaid', when: [{ eq: 'medicaid' }], then: { exactMatch: true } },
    { id: 'other', when: [{ any: true }], then: { exactMatch: false } },
  ],
};

export const PERSON_MATCHING_RULES = [PERSON_MATCHING, PERSON_MATCH_IDENTIFIERS] as const;
