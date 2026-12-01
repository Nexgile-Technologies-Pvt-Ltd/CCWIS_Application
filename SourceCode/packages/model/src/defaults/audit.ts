import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Increment 136 (F3): the agency's audit settings (product owner, 2026-10-31, defaults).
 *
 * - retention-years: how long exported audit records are locked (S3 Object Lock retain-until).
 * - object-lock-mode: GOVERNANCE (an authorised administrator can remove a lock, for example in a
 *   development environment) or COMPLIANCE (nobody can, not even the account root). Default
 *   GOVERNANCE; an agency moves to COMPLIANCE in production when its policy requires it.
 * - record-views: 'single' logs each time a user opens one case, report or person record (not lists
 *   or searches); 'off' logs none.
 */
export const AUDIT_SETTINGS: DecisionTable = {
  key: 'audit.settings',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'retention-years', when: [{ eq: 'retention-years' }], then: { value: 7 } },
    { id: 'object-lock-mode', when: [{ eq: 'object-lock-mode' }], then: { value: 'GOVERNANCE' } },
    { id: 'record-views', when: [{ eq: 'record-views' }], then: { value: 'single' } },
  ],
};

export const AUDIT_RULES = [AUDIT_SETTINGS] as const;
