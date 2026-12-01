import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const rules = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const codes = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;

/** Increment 282: the adoption subsidy stop (ADP3-23…3-33). */
describe('increment 282 adoption subsidy defaults', () => {
  it('the subsidy stop completes on the approved agreement; break the link waits for it', () => {
    const out = evaluate(rules('casework.adoption-stop-order'), { program: 'adoption' }).outputs;
    const by = Object.fromEntries(out.map((o) => [o['stop'], o]));
    expect(by['adoption-subsidy']).toMatchObject({
      requires: 'adoption-planning',
      complete: 'subsidy-approved',
      label: 'Adoption subsidy',
    });
    expect(String(by['break-the-link']!['requires']).split(',')).toEqual([
      'adoption-planning',
      'adoption-subsidy',
    ]);
  });

  it('four adoption agreement types in the video order, each of the adoption program', () => {
    const table = rules('finance.subsidy-agreement-type');
    const adoption = table.rules.filter((r) => r.then['program'] === 'adoption');
    expect(adoption.map((r) => (r.when[0] as { eq: string }).eq)).toEqual([
      'title-iv-e-adoption-medicaid-only',
      'title-iv-e-adoption-non-recurring-only',
      'state-adoption',
      'title-iv-e-adoption',
    ]);
    expect(codes('subsidy-placed-by').values.map((v) => v.key)).toContain('title-iv-e-agency');
    expect(codes('subsidy-placed-from').values.map((v) => v.key)).toContain('within-state');
  });
});
