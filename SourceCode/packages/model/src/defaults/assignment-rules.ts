import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Increment 175 (CJAMS Kinship Navigator document "Case Assignment"; ROA CPS OOS suite r37): the
 * Assign Service Case rules, as agency settings (rules are data):
 * - `family-first`: "No worker of any type (Child, Admin) can be assigned to a case until a family
 *   worker has been assigned."
 * - `one-family-worker`: "No more than one family worker can be assigned to the same case."
 * - `offer-primary`: whether the Responsibility list offers "Primary worker" (CJAMS offers
 *   Administrative, Child and Family; the product's primary worker is off by default).
 */
export const ASSIGNMENT_RULES: DecisionTable = {
  key: 'casework.assignment-rules',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'family-first', when: [{ eq: 'family-first' }], then: { value: true } },
    { id: 'one-family-worker', when: [{ eq: 'one-family-worker' }], then: { value: true } },
    { id: 'offer-primary', when: [{ eq: 'offer-primary' }], then: { value: false } },
  ],
};

/**
 * Increment 190 (KIN-32; CJAMS Kinship Navigator document "Case Assignment" and "User
 * Deactivation"): what happens to a deactivated user's open assignment on a service case, by the
 * assignment's responsibility.
 * - `to-supervisor`: the assignment ends and the case defaults to its supervisor ("the system will
 *   default to the supervisor and end the caseworker assignment"); the family worker is cleared.
 * - `next-supervisor`: the case goes to the next available supervisor ("the case will be assigned to
 *   the next available supervisor"): an active user who may assign cases, from the departing
 *   supervisor's home unit first (`pool` `home-unit-then-agency`) or anywhere in the agency
 *   (`agency`), with the fewest open cases (product default; open question Q190-3).
 * - `end`: the assignment ends (child and administrative workers).
 */
export const CASE_USER_DEACTIVATION: DecisionTable = {
  key: 'casework.user-deactivation',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['responsibility'],
  outputs: ['action', 'pool'],
  rules: [
    { id: 'family', when: [{ eq: 'family' }], then: { action: 'to-supervisor', pool: '' } },
    {
      id: 'supervisor',
      when: [{ eq: 'supervisor' }],
      then: { action: 'next-supervisor', pool: 'home-unit-then-agency' },
    },
    { id: 'other', when: [{ any: true }], then: { action: 'end', pool: '' } },
  ],
};

export const ASSIGNMENT_RULES_RULES = [ASSIGNMENT_RULES, CASE_USER_DEACTIVATION] as const;
