import type { DecisionTable } from '@ccwis/engine-rules';
import { ADOPTION_STOP_ORDER_V2 } from './adoption-281.js';

/**
 * Increment 282 (ADP3-23…3-33, ADP4-22): stop order v3. Break the link waits for the adoption
 * subsidy stop as well as the adoption planning stop: the subsidy stop completes on
 * `subsidy-approved` (the adoption subsidy agreement is approved). An agency that breaks the link
 * without a subsidy agreement drops `adoption-subsidy` from the `requires` of the break-the-link row
 * (PR5: a setting, not code).
 */
export const ADOPTION_STOP_ORDER_V3: DecisionTable = {
  ...ADOPTION_STOP_ORDER_V2,
  version: 3,
  rules: ADOPTION_STOP_ORDER_V2.rules.map((r) =>
    r.id === 'break-the-link'
      ? { ...r, then: { ...r.then, requires: 'adoption-planning,adoption-subsidy' } }
      : r,
  ),
};
