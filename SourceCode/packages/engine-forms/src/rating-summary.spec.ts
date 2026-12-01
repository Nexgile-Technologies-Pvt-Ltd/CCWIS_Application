import type { DecisionTable } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { type FormDefinition, validateResponse } from './form.js';
import { ratingSummary } from './rating-summary.js';

// Increment 212: a synthetic rated form (generic wording) with a per-person section and a rule box.
const SCALE = { anchors: [0, 1, 2, 3].map((value) => ({ value, label: `Point ${value}` })) };
const rating = (key: string, label: string) => ({ key, label, type: 'rating' as const, scale: SCALE });
const RULE: DecisionTable = {
  key: 'syn.rule',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['immediate'],
  outputs: ['level'],
  rules: [
    { id: 'hi', when: [{ gte: 1 }], then: { level: 'high' } },
    { id: 'lo', when: [{ any: true }], then: { level: 'low' } },
  ],
};
const DEF: FormDefinition = {
  key: 'syn.rated',
  version: 1,
  sections: [
    {
      key: 'items',
      label: 'Items',
      fields: [
        rating('n1', 'Need one'),
        rating('n2', 'Need two'),
        rating('s1', 'Strength one'),
        { key: 'none', label: 'No person to identify', type: 'checkbox' },
        { key: 'manualLevel', label: 'Level (entered)', type: 'select', codeTable: 'syn-level' },
      ],
    },
    {
      key: 'people',
      label: 'People',
      required: true,
      requiredUnless: ['none'],
      repeat: { persons: 'case.persons', personLabel: 'Person', addLabel: 'Add person' },
      fields: [rating('p1', 'Person need')],
    },
  ],
  ratingSummary: {
    rows: [
      { key: 'useful', label: 'Useful', group: 'Strengths', values: [0, 1], sources: [{ fields: ['s1'] }] },
      {
        key: 'action',
        label: 'Action',
        group: 'Needs',
        values: [2],
        actionable: 'action',
        sources: [{ fields: ['n1', 'n2'] }, { section: 'people', fields: ['p1'], suffix: ' - P{n}' }],
      },
      {
        key: 'immediate',
        label: 'Immediate',
        group: 'Needs',
        values: [3],
        actionable: 'immediate',
        sources: [{ fields: ['n1', 'n2'] }, { section: 'people', fields: ['p1'], suffix: ' - P{n}' }],
      },
    ],
    rule: {
      label: 'Rule box',
      table: 'syn.rule',
      outputs: [{ key: 'level', label: 'Level', codeTable: 'syn-level', manual: 'manualLevel' }],
      resolved: RULE,
    },
  },
};

describe('rating summary (increment 212)', () => {
  it('lists the items per row, labels entries with their number and counts the actionable needs', () => {
    const s = ratingSummary(DEF, {
      n1: 2,
      n2: 3,
      s1: 1,
      people: [
        { person: 'SYN-P1', p1: 3 },
        { person: 'SYN-P2', p1: 2 },
      ],
    })!;
    expect(s.lines.map((l) => [l.key, l.items])).toEqual([
      ['useful', ['Strength one']],
      ['action', ['Need one', 'Person need - P2']],
      ['immediate', ['Need two', 'Person need - P1']],
    ]);
    expect(s.counts).toEqual({ useful: 1, action: 2, immediate: 2 });
    expect(s.actionable).toEqual({ action: 2, immediate: 2 });
    expect(s.rule?.values[0]).toMatchObject({ value: 'high', manual: false });
  });

  it('uses the entered value before the rule, and no value without a rule table', () => {
    expect(ratingSummary(DEF, { n1: 0, manualLevel: 'low' })!.rule?.values[0]).toMatchObject({
      value: 'low',
      manual: true,
    });
    expect(ratingSummary(DEF, { n1: 0 })!.rule?.values[0]?.value).toBe('low');
    const noTable = {
      ...DEF,
      ratingSummary: { ...DEF.ratingSummary!, rule: { ...DEF.ratingSummary!.rule!, resolved: undefined } },
    };
    expect(ratingSummary(noTable, {})!.rule?.values[0]?.value).toBeNull();
    expect(ratingSummary({ ...DEF, ratingSummary: undefined }, {})).toBeNull();
  });

  it('a required per-person section needs no entry while its named box is ticked', () => {
    expect(validateResponse(DEF, { people: [] }).map((e) => e.field)).toContain('people');
    expect(validateResponse(DEF, { none: true, people: [] }).map((e) => e.field)).not.toContain('people');
  });
});
