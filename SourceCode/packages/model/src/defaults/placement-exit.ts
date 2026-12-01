import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Increment 266 (GAP2-31, GAP4-26, GAP4-27; ADP4-11, ADP4-12): the placement exit types, split from
 * removal-cjams.ts (increment 176) when the third type and the reasons per type were added.
 */

/** The reasons for exit that mean the child leaves care (each maps to an AFCARS discharge reason). */
const PERMANENT_REASONS = [
  'custody-guardianship-relative',
  'custody-guardianship-non-relative',
  'adoption-non-relative',
  'adoption-relative',
  'reunification',
  'living-with-relatives',
  'emancipation',
  'transfer',
  'runaway',
  'death',
].join(',');

/**
 * Which exit types end the child's removal when approved (S-ADP r97-101, S-GAP r92-95).
 * v2 (increment 266; GAP2-31, GAP4-26, GAP4-27, ADP4-11, ADP4-12): the third type "Change of
 * placement structure only"; `reasons` lists the Reason for exit values the type offers
 * (comma-separated `placement-exit-reason` keys, in order; '' offers every value), and the API
 * refuses any other; `confirm` true asks the worker to confirm before the exit is sent, because the
 * removal and the out-of-home program assignment end with it once the supervisor approves.
 */
export const PLACEMENT_EXIT_TYPE: DecisionTable = {
  key: 'casework.placement-exit-type',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['exitType'],
  outputs: ['endsRemoval', 'endReason', 'reasons', 'confirm'],
  rules: [
    {
      id: 'permanent',
      when: [{ eq: 'permanently-leaving' }],
      then: { endsRemoval: true, endReason: 'exit', reasons: PERMANENT_REASONS, confirm: true },
    },
    {
      id: 'change',
      when: [{ eq: 'change-of-placement' }],
      then: {
        endsRemoval: false,
        endReason: 'moved',
        reasons: 'child-needs,provider-request,other',
        confirm: false,
      },
    },
    {
      id: 'structure',
      when: [{ eq: 'change-of-structure' }],
      then: {
        endsRemoval: false,
        endReason: 'structure-changed',
        reasons: 'structure-change,other',
        confirm: false,
      },
    },
    {
      id: 'other',
      when: [{ any: true }],
      then: { endsRemoval: false, endReason: 'other', reasons: '', confirm: false },
    },
  ],
};
