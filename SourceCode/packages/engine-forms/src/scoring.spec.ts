import type { DecisionTable } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { formFacts, liveDecision } from './facts.js';
import { scoreForm } from './scoring.js';
import { subjectIds } from './subjects.js';
import type { FormDefinition } from './types.js';
import { validateResponse } from './form.js';

const ANY = { any: true } as const;
const POINTS: DecisionTable = {
  key: 't.points',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['item', 'answer'],
  outputs: ['neglect', 'abuse'],
  rules: [
    { id: 'a', when: [{ eq: 'report' }, { eq: 'neglect' }], then: { neglect: 1, abuse: 0 } },
    { id: 'b', when: [{ eq: 'drugs' }, { eq: 'not-engaged' }], then: { neglect: 0, abuse: 1 } },
    { id: 'c', when: [{ eq: 'kinds' }, { eq: 'x' }], then: { neglect: 2, abuse: 0 } },
    { id: 'none', when: [ANY, ANY], then: { neglect: 0, abuse: 0 } },
  ],
};
const LEVEL: DecisionTable = {
  key: 't.level',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['neglect', 'abuse'],
  outputs: ['level'],
  rules: [
    { id: 'high', when: [{ gte: 3 }, ANY], then: { level: 'high' } },
    { id: 'low', when: [ANY, ANY], then: { level: 'low' } },
  ],
};
const FINAL: DecisionTable = {
  key: 't.final',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['scored', 'policy'],
  outputs: ['level'],
  rules: [
    { id: 'p', when: [ANY, { eq: true }], then: { level: 'very-high' } },
    { id: 's', when: [ANY, ANY], then: { level: 'scored' } },
  ],
};

const FORM: FormDefinition = {
  key: 't.form',
  version: 1,
  facts: { policy: { anyOf: ['po1'], equals: 'yes' } },
  scoring: {
    points: 't.points',
    columns: [
      { key: 'neglect', label: 'Neglect Score' },
      { key: 'abuse', label: 'Abuse Score' },
    ],
    items: [
      { key: 'report', fields: ['report'] },
      { key: 'substance', fields: ['substance', 'drugs'] },
      { key: 'kinds', fields: ['kinds'] },
    ],
    level: 't.level',
    fact: 'scored',
    resolved: { points: POINTS, level: LEVEL },
  },
  sections: [
    {
      key: 's',
      label: 'S',
      fields: [
        { key: 'report', label: 'Report', type: 'radio' },
        { key: 'substance', label: 'Substance', type: 'radio' },
        {
          key: 'drugs',
          label: 'Drugs',
          type: 'radio',
          visibleWhen: { field: 'substance', equals: 'yes' },
        },
        { key: 'kinds', label: 'Kinds', type: 'multiselect' },
        { key: 'po1', label: 'Policy', type: 'radio' },
        { key: 'when', label: 'When', type: 'datetime', required: true },
        { key: 'who', label: 'Who', type: 'select', optionsFrom: 'case.persons' },
        {
          key: 'children',
          label: 'Children',
          type: 'grid',
          addLabel: '+ ADD ANOTHER',
          columns: [
            { key: 'child', label: 'Child', type: 'select', optionsFrom: 'case.children', subject: true },
            { key: 'age', label: 'Age', type: 'text', fillFrom: { column: 'child', attribute: 'age' } },
          ],
        },
        {
          key: 'final',
          label: 'Final',
          type: 'decision',
          decision: { table: 't.final', output: 'level', manual: [], resolved: FINAL },
        },
      ],
    },
  ],
};

describe('scoring (increment 147, CJAMS MFIRA index)', () => {
  it('sums each item, skips hidden answers, and gives the level and the final decision', () => {
    const answers = { report: 'neglect', substance: 'no', drugs: 'not-engaged', kinds: ['x', 'y'] };
    const hidden = scoreForm(FORM, answers);
    expect(hidden?.items['substance']).toEqual({ neglect: 0, abuse: 0 });
    expect(hidden?.totals).toEqual({ neglect: 3, abuse: 0 });
    expect(hidden?.level).toBe('high');
    const shown = scoreForm(FORM, { ...answers, substance: 'yes' });
    expect(shown?.items['substance']).toEqual({ neglect: 0, abuse: 1 });
    expect(formFacts(FORM, { ...answers, po1: 'no' })).toMatchObject({ scored: 'high', policy: false });
    const final = FORM.sections[0]!.fields.find((f) => f.key === 'final')!;
    expect(liveDecision(FORM, final, { ...answers, po1: 'yes' })).toBe('very-high');
    expect(liveDecision(FORM, final, answers)).toBe('scored');
  });

  it('averages a column over the answers that score in it (increment 208)', () => {
    const columns = FORM.scoring!.columns.map((c) => (c.key === 'neglect' ? { ...c, average: true } : c));
    const averaged = { ...FORM, scoring: { ...FORM.scoring!, columns } };
    // report scores 1 and kinds 'x' scores 2 in neglect: (1 + 2) / 2.
    const s = scoreForm(averaged, {
      report: 'neglect',
      kinds: ['x', 'y'],
      substance: 'yes',
      drugs: 'not-engaged',
    });
    expect(s?.totals).toEqual({ neglect: 1.5, abuse: 1 });
    expect(scoreForm(averaged, {})?.totals).toEqual({ neglect: 0, abuse: 0 });
  });

  it('gives nothing when the tables are not attached', () => {
    expect(scoreForm({ ...FORM, scoring: { ...FORM.scoring!, resolved: {} } }, {})).toBeNull();
  });

  it('checks date-times and people options, and lists the subjects of a child grid', () => {
    const options = (t: string) =>
      t === 'case.children' ? ['c1', 'c2'] : t === 'case.persons' ? ['p1'] : [];
    const problems = validateResponse(
      FORM,
      { when: '2026-10-08', who: 'p2', children: [{ child: 'c3' }] },
      options,
    );
    expect(problems.map((p) => p.field)).toEqual(['when', 'who', 'children.0.child']);
    expect(
      validateResponse(FORM, { when: '2026-10-08T17:35', who: 'p1', children: [{ child: 'c1' }] }, options),
    ).toEqual([]);
    expect(subjectIds(FORM, { children: [{ child: 'c1' }, { child: 'c2' }, { child: 'c1' }] })).toEqual([
      'c1',
      'c2',
    ]);
  });
});
