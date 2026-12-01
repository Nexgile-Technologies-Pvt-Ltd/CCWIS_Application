import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import { GAP_STEP_ORDER } from './guardianship-268.js';
import { GAP_APPLICATION } from './guardianship-269.js';
import { GAP_DISCLOSURE, GUARDIANSHIP_270_RULES } from './guardianship-270.js';
import { GUARDIANSHIP_276_RULES } from './guardianship-276.js';
import { GAP_DOCUMENT_FLOW } from './permanency-cjams.js';

/**
 * Guardianship by a relative from foster care (reference GAP flow, FD 06; increment 43). The family
 * worker records the relative's home, the signed application, the suitability report and the
 * disclosure checklist; finalisation needs the court's order of custody and guardianship.
 */
export const GUARDIANSHIP: WorkflowDefinition = {
  key: 'casework.guardianship',
  version: 1,
  initial: 'planning',
  states: [
    { key: 'planning', label: 'Planning the guardianship' },
    { key: 'finalised', label: 'Guardianship granted', terminal: true },
    { key: 'withdrawn', label: 'Guardianship plan withdrawn', terminal: true },
  ],
  transitions: [
    // Increment 270 (Q6): saving the closing checklist performs 'finalise' (there is no separate
    // Finalise action); the guards are checked when the checklist is saved.
    {
      action: 'finalise',
      from: ['planning'],
      to: 'finalised',
      roles: ['casework.case.use'],
      guards: [
        'placed-with-relative',
        'guardianship-goal',
        'application',
        'suitability',
        'disclosure',
        'court-order',
        'under-age',
      ],
    },
    { action: 'withdraw', from: ['planning'], to: 'withdrawn', roles: ['casework.case.use'] },
  ],
};

/** What finalising needs (FD 06 eligibility): agencies set their own values. */
export const GUARDIANSHIP_REQUIREMENTS: DecisionTable = {
  key: 'casework.guardianship-requirements',
  // v2 (increment 178, FD 06 ¶71, S-GAP r77-98): approved application and disclosure; finalisation
  // ends the removal, living arrangements and service logs (1 = yes).
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['requirement'],
  outputs: ['value'],
  rules: [
    // Lived with the relative for at least six consecutive months (FD 06).
    { id: 'months', when: [{ eq: 'months-with-relative' }], then: { value: 6 } },
    // Under 18 when the court grants custody and guardianship (FD 06).
    { id: 'age', when: [{ eq: 'max-age-at-order' }], then: { value: 18 } },
    // 1 = finalising sends the exit from care (reason guardianship) for approval.
    { id: 'ends-removal', when: [{ eq: 'finalisation-ends-removal' }], then: { value: 1 } },
    { id: 'ends-arrangements', when: [{ eq: 'finalisation-ends-living-arrangements' }], then: { value: 1 } },
    { id: 'ends-logs', when: [{ eq: 'finalisation-ends-service-logs' }], then: { value: 1 } },
    { id: 'application-approval', when: [{ eq: 'application-approval' }], then: { value: 1 } },
    { id: 'disclosure-approval', when: [{ eq: 'disclosure-approval' }], then: { value: 1 } },
  ],
};

export const GUARDIANSHIP_FORMS = [GAP_APPLICATION, GAP_DISCLOSURE] as const;
export const GUARDIANSHIP_WORKFLOWS = [GUARDIANSHIP, GAP_DOCUMENT_FLOW] as const;
/** Increment 268: with the planning page's step order rule. */
export const GUARDIANSHIP_RULES = [
  GUARDIANSHIP_REQUIREMENTS,
  GAP_STEP_ORDER,
  // Increments 269 and 270: the placement structures approved for guardianship assistance.
  ...GUARDIANSHIP_270_RULES,
  // Increment 276: guardianship activation and the case program label.
  ...GUARDIANSHIP_276_RULES,
] as const;
