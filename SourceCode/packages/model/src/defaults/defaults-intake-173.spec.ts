import { evaluate } from '@ccwis/engine-rules';
import { validateResponse } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS, ROA_DETAILS, SEN_PERSON_SETTINGS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;

/** Increment 173: CJAMS ROA CPS, I&R and SEN intake defaults (regression suites, SEN document). */
describe('increment 173 intake defaults', () => {
  it('the Kinship lists, shared by ROA CPS, in the CJAMS order', () => {
    expect(table('service-type-requested').values).toHaveLength(34);
    expect(table('service-type-requested').values[0]).toEqual({
      key: 'adoption-subsidy',
      label: 'Adoption Subsidy',
    });
    expect(table('suggested-resource-type').values).toHaveLength(45);
    expect(table('ir-checkbox').values).toHaveLength(35);
    expect(table('roa-source-type').values.map((v) => v.label)).toEqual(['In State', 'Out of State']);
    // The SEN purpose is retired: SEN is a CPS report.
    expect(table('intake-purpose').values.map((v) => v.key)).not.toContain('substance-exposed-newborn');
  });

  it('ROA CPS details: CPS ID required in state only; jurisdiction and ROA state by the choice', () => {
    const keys = (answers: Record<string, string>) =>
      validateResponse(ROA_DETAILS, answers, (t) => table(t).values.map((v) => v.key)).map((e) => e.field);
    expect(keys({ sourceType: 'in-state' })).toEqual(['serviceType', 'cpsId']);
    expect(keys({ sourceType: 'out-of-state', serviceType: 'legal' })).toEqual([]);
    expect(keys({ sourceType: 'in-state', serviceType: 'legal', cpsId: 'SYN-1' })).toEqual([]);
  });

  it('kinship requires the reporter; I&R the requester zip code; RFS is unchanged', () => {
    const guards = (key: string) =>
      PRODUCT_DEFAULTS.workflows.find((w) => w.key === key)!.transitions.find((t) => t.action === 'submit')
        ?.guards ?? [];
    expect(guards('kin.report')).toContain('reporter-recorded');
    expect(guards('rfs.report')).not.toContain('reporter-recorded');
    expect(guards('info-referral.report')).toContain('requester-recorded');
    expect(guards('info-referral.report')).not.toContain('details-recorded');
  });

  it('SEN flag: under 65 days; historic after 90 days or past 120 days of age', () => {
    const v = (setting: string) => evaluate(SEN_PERSON_SETTINGS, { setting }).outputs[0]?.['value'];
    expect([v('eligible-under-days'), v('historic-after-days'), v('historic-age-days')]).toEqual([
      65, 90, 120,
    ]);
    expect(table('sen-substance-class').values.every((x) => x.key.startsWith('syn-'))).toBe(true);
  });
});
