import { describe, expect, it } from 'vitest';
import { summarise } from './summary.js';
import type { FormDefinition } from './types.js';

const def: FormDefinition = {
  key: 'syn.summary',
  version: 1,
  sections: [
    {
      key: 's1',
      label: 'Section I',
      fields: [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'kinds', label: 'Kinds', type: 'multiselect', codeTable: 'syn-kind' },
        { key: 'help', label: 'Help', type: 'guidance', text: 'Not summarised' },
        { key: 'other', label: 'Other', type: 'text', visibleWhen: { field: 'name', equals: 'x' } },
      ],
    },
    {
      key: 's2',
      label: 'Section II',
      fields: [
        {
          key: 'team',
          label: 'Team',
          type: 'grid',
          columns: [
            { key: 'who', label: 'Who', type: 'select', optionsFrom: 'case.persons' },
            { key: 'note', label: 'Note', type: 'text' },
            { key: 'sig', label: 'Signature', type: 'signature' },
          ],
        },
        { key: 'agree', label: 'Agrees', type: 'checkbox' },
      ],
    },
    { key: 's3', label: 'Section III', fields: [{ key: 'later', label: 'Later', type: 'text' }] },
  ],
};

const label = (table: string, key: string) => `${table}:${key}`;

describe('summarise (increment 183, POSC Section V)', () => {
  it('lists the answered, shown fields of the named sections in words', () => {
    const lines = summarise(
      def,
      {
        name: 'SYN Name',
        kinds: ['a', 'b'],
        other: 'hidden',
        team: [
          { who: 'p1', note: 'SYN note', sig: 'data:image/png;base64,AAAA' },
          { who: null, note: '', sig: null },
        ],
        agree: false,
        later: 'not asked for',
      },
      ['s1', 's2'],
      label,
    );
    expect(lines).toEqual([
      { section: 'Section I', label: 'Name', value: 'SYN Name' },
      { section: 'Section I', label: 'Kinds', value: 'syn-kind:a, syn-kind:b' },
      { section: 'Section II', label: 'Team', value: 'case.persons:p1 · SYN note' },
      { section: 'Section II', label: 'Agrees', value: 'No' },
    ]);
  });

  it('is empty when nothing is answered', () => {
    expect(summarise(def, {}, ['s1', 's2', 's3'], label)).toEqual([]);
  });
});
