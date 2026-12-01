import type request from 'supertest';
import { overrideRule } from './config-override.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<{ Authorization: string }>;

/**
 * Increment 168 (Q168-2): an agency that allows `percent` for all of a payment's ancillary
 * adjustments together, instead of the product default (15% for each adjustment).
 */
export async function cumulativeAdjustmentCap(api: Api, as: As, percent: number): Promise<void> {
  await overrideRule(api, as, ['adminOne', 'adminTwo'], {
    key: 'finance.adjustment-settings',
    payload: {
      key: 'finance.adjustment-settings',
      version: 2,
      hitPolicy: 'UNIQUE',
      inputs: ['parameter'],
      outputs: ['value'],
      rules: [
        { id: 'ancillary-max-percent', when: [{ eq: 'ancillary-max-percent' }], then: { value: percent } },
        { id: 'ancillary-cap-scope', when: [{ eq: 'ancillary-cap-scope' }], then: { value: 'cumulative' } },
        {
          id: 'ancillary-dates-reasons',
          when: [{ eq: 'ancillary-dates-reasons' }],
          then: { value: 'change-in-dates' },
        },
      ],
    },
  });
}
