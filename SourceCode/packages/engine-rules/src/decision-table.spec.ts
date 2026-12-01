import { ValidationError } from '@ccwis/contracts';
import { describe, expect, it } from 'vitest';
import { type DecisionTable, evaluate } from './decision-table.js';

// Synthetic response-time table; real screening tables arrive as configuration seeds, never as code (PR5).
const responseTime: DecisionTable = {
  key: 'synthetic.response-time',
  version: 3,
  hitPolicy: 'UNIQUE',
  inputs: ['severity', 'childAge'],
  outputs: ['responseHours'],
  rules: [
    { id: 'r1', when: [{ eq: 'high' }, { any: true }], then: { responseHours: 24 } },
    { id: 'r2', when: [{ in: ['moderate', 'low'] }, { lt: 3 }], then: { responseHours: 24 } },
    { id: 'r3', when: [{ eq: 'moderate' }, { gte: 3 }], then: { responseHours: 72 } },
    { id: 'r4', when: [{ eq: 'low' }, { gte: 3 }], then: { responseHours: 120 } },
  ],
};

describe('rules engine v0 conformance', () => {
  it('returns the output and pins the table key and version on the result', () => {
    const result = evaluate(responseTime, { severity: 'moderate', childAge: 7 });
    expect(result).toEqual({
      tableKey: 'synthetic.response-time',
      tableVersion: 3,
      matchedRuleIds: ['r3'],
      outputs: [{ responseHours: 72 }],
    });
  });

  it('applies range conditions', () => {
    expect(evaluate(responseTime, { severity: 'low', childAge: 2 }).matchedRuleIds).toEqual(['r2']);
  });

  it('UNIQUE fails loudly on overlapping rules instead of guessing', () => {
    const catchAll = { id: 'r5', when: [{ any: true }, { any: true }], then: { responseHours: 1 } } as const;
    const overlapping: DecisionTable = { ...responseTime, rules: [...responseTime.rules, catchAll] };
    expect(() => evaluate(overlapping, { severity: 'high', childAge: 1 })).toThrow(ValidationError);
  });

  it('FIRST returns the first hit and COLLECT returns all hits', () => {
    const facts = { severity: 'high', childAge: 1 };
    const any = { id: 'r0', when: [{ any: true }, { any: true }], then: { responseHours: 0 } } as const;
    const first = { ...responseTime, hitPolicy: 'FIRST' as const, rules: [...responseTime.rules, any] };
    const collect = { ...first, hitPolicy: 'COLLECT' as const };
    expect(evaluate(first, facts).matchedRuleIds).toEqual(['r1']);
    expect(evaluate(collect, facts).matchedRuleIds).toEqual(['r1', 'r0']);
  });

  it('rejects missing inputs', () => {
    expect(() => evaluate(responseTime, { severity: 'high' })).toThrow(ValidationError);
  });
});
