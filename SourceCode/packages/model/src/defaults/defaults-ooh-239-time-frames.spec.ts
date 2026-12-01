import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const table = () => PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.plan-time-frame')!;
const frames = (plan: string) => evaluate(table(), { plan }).outputs;

/** Increment 239 (OOH-45, Q-A5): the case plan and youth transition plan time frames. */
describe('increment 239 plan time frames', () => {
  it('is a registered COLLECT table keyed by plan', () => {
    expect(table()).toMatchObject({ version: 1, hitPolicy: 'COLLECT', inputs: ['plan'] });
  });

  it('starts with 0–60 days, then 6-month periods, for both plans', () => {
    for (const plan of ['case-plan', 'transition-plan']) {
      const rows = frames(plan);
      expect(rows[0]).toMatchObject({
        frame: '0-60-days',
        label: '0–60 days',
        order: 1,
        fromDay: 0,
        toDay: 60,
      });
      expect(rows.map((r) => r['frame'])).toContain('6-12-months');
      expect(rows.at(-1)).toMatchObject({ toDay: null });
    }
  });

  it('the periods follow one another with no gap or overlap', () => {
    const rows = frames('case-plan');
    rows.slice(1).forEach((r, i) => expect(r['fromDay']).toBe((rows[i]!['toDay'] as number) + 1));
    expect(new Set(rows.map((r) => r['frame'])).size).toBe(rows.length);
  });
});
