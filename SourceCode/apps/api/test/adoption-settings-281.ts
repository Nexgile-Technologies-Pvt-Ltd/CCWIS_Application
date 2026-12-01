import { ADOPTION_PLANNING_COMPLETE, ADOPTION_STOP_ORDER_V3 } from '@ccwis/model';
import type request from 'supertest';
import { overrideRule } from './config-override.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;

/**
 * Increment 281: an agency that lets the planning (the disclosure) go on before the TPR
 * recommendation and needs no planning sub-step but the disclosure (both tables are settings).
 * Increment 282: and breaks the link without an adoption subsidy agreement (stop order v3 setting).
 */
export async function disclosureOnlyPlanning(api: Api, as: As, admins: readonly [string, string]) {
  await overrideRule(api, as, admins, {
    key: 'casework.adoption-stop-order',
    payload: {
      ...ADOPTION_STOP_ORDER_V3,
      version: 4,
      rules: ADOPTION_STOP_ORDER_V3.rules.map((r) => {
        if (r.id === 'adoption-planning') return { ...r, then: { ...r.then, requires: '' } };
        if (r.id === 'break-the-link') return { ...r, then: { ...r.then, requires: 'adoption-planning' } };
        return r;
      }),
    },
  });
  await overrideRule(api, as, admins, {
    key: 'casework.adoption-planning-complete',
    payload: {
      ...ADOPTION_PLANNING_COMPLETE,
      version: 2,
      rules: ADOPTION_PLANNING_COMPLETE.rules.map((r) =>
        r.id === 'disclosure' ? r : { ...r, then: { ...r.then, required: 0 } },
      ),
    },
  });
}
