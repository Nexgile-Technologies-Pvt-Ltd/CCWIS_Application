import { describe, expect, it } from 'vitest';
import { codeTables, normaliseResponse } from './normalise.js';
import type { FormDefinition } from './types.js';

const def: FormDefinition = {
  key: 'syn-form',
  version: 1,
  sections: [
    {
      key: 's',
      label: 'S',
      fields: [
        { key: 'caregivers', label: 'Caregiver(S)', type: 'multiselect', optionsFrom: 'case.persons' },
        { key: 'kinds', label: 'Kinds', type: 'multiselect', codeTable: 't' },
        { key: 'who', label: 'Who', type: 'select', codeTable: 't' },
        {
          key: 'members',
          label: 'Members',
          type: 'grid',
          columns: [{ key: 'caregiver', label: 'Primary Caregiver', type: 'select', codeTable: 'g' }],
        },
      ],
    },
  ],
};

describe('normaliseResponse (increment 181)', () => {
  it('turns a single stored value of a multi-select into a list of one', () => {
    const out = normaliseResponse(def, { caregivers: 'SYN-P1', kinds: ['a', 'b'], who: 'x' });
    expect(out).toEqual({ caregivers: ['SYN-P1'], kinds: ['a', 'b'], who: 'x' });
  });

  it('leaves a response with nothing to repair as it is', () => {
    const answers = { caregivers: ['SYN-P1'], who: 'x' };
    expect(normaliseResponse(def, answers)).toBe(answers);
    expect(normaliseResponse(def, { who: 'x' })).toEqual({ who: 'x' });
  });

  it("lists the code tables of the fields and of a grid's select columns (B:157)", () => {
    expect(codeTables(def)).toEqual(['t', 'g']);
  });
});
