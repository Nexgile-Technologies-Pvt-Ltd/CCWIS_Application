import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const codes = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!.values;

/** Increment 241 (OOH-11, 12, 14, 15; spec part B, B2): court petition, hearing and custody values. */
describe('increment 241 court defaults', () => {
  it('lists Shelter first among the petition types', () => {
    expect(codes('petition-type')[0]).toEqual({ key: 'shelter', label: 'Shelter' });
  });

  it('has the custody values of the out-of-home walk', () => {
    const labels = codes('custodian-type').map((v) => v.label);
    expect(labels).toContain('Shelter care order to agency');
    expect(labels).toContain('Committed to the agency');
  });

  it('warns of a hearing within 30 days whose petition is not filed', () => {
    const table = rule('court.hearing-alerts');
    const out = (daysUntilHearing: number, petitionFiled: boolean) =>
      evaluate(table, { daysUntilHearing, petitionFiled }).outputs[0];
    expect(out(12, false)).toEqual({
      message: 'You have an upcoming hearing within the next 30 days, and have not yet filed the petition',
      tone: 'warning',
    });
    expect(out(0, false)).toBeDefined();
    expect(out(30, false)).toBeDefined();
    expect(out(31, false)).toBeUndefined();
    expect(out(-1, false)).toBeUndefined();
    expect(out(5, true)).toBeUndefined();
  });

  it('gives the petition help text: court within 24 hours or the next business day', () => {
    const text = evaluate(rule('court.petition-help'), { topic: 'petition' }).outputs[0]?.['text'];
    expect(text).toBe(
      'Removed children must have court oversight. After an emergency removal, the court hearing is within 24 hours or the next business day.',
    );
  });
});
