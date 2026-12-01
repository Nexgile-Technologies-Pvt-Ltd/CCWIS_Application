import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Supervisor workload view (increment 165; model2 `sup-workload` "Caseload standard ratio", rule
 * RL-CASELOAD "Caseload limits per worker", staff management "Weighted caseload"). Q80 (product
 * owner): no workload weights (MFIRA) given yet, so the product defaults are neutral: every open item
 * weighs 1 and no caseload standard is set. An agency adds rows here.
 */

/**
 * The weight of one open item, by kind (intake, investigation, service-case, placement) and its
 * program or response (the intake purpose, the CPS pathway ir/ar/roh, the service case program area,
 * the placement setting). FIRST hit: put the specific rows above the catch-all.
 */
export const WORKLOAD_WEIGHTS: DecisionTable = {
  key: 'work.workload-weights',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['kind', 'subKind'],
  outputs: ['weight'],
  rules: [{ id: 'default', when: [{ any: true }, { any: true }], then: { weight: 1 } }],
};

/**
 * The caseload standard (the weighted score a worker is measured against) by role key. A worker with
 * several roles is measured against the lowest standard any of them sets. `standard: null` means no
 * standard: the view says "No standard set".
 */
export const CASELOAD_STANDARDS: DecisionTable = {
  key: 'work.caseload-standards',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['role'],
  outputs: ['standard'],
  rules: [{ id: 'none', when: [{ any: true }], then: { standard: null } }],
};

/**
 * How the view reads due dates and the standard: `due-soon-days` (an open timer due within this many
 * days is "due soon") and `near-percent` (a score at or above this share of the standard is "near").
 */
export const WORKLOAD_SETTINGS: DecisionTable = {
  key: 'work.workload-settings',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'due-soon-days', when: [{ eq: 'due-soon-days' }], then: { value: 3 } },
    { id: 'near-percent', when: [{ eq: 'near-percent' }], then: { value: 90 } },
  ],
};

export const WORKLOAD_RULES = [WORKLOAD_WEIGHTS, CASELOAD_STANDARDS, WORKLOAD_SETTINGS] as const;

/** Increment 165: supervisors and directors read their teams' workload (scope by role configuration). */
export const WORKLOAD_GRANTS: readonly [string, 'read'][] = [['workflow.workload.read', 'read']];
