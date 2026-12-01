import { describe, expect, it } from 'vitest';
import { type FormDefinition, validateResponse } from './form.js';
import { cellShown } from './grid.js';
import type { FieldDefinition } from './types.js';

const death: FieldDefinition = {
  key: 'deathOn',
  label: 'Date of parent death',
  type: 'date',
  required: true,
  visibleWhen: { field: 'factor', equals: 'death' },
};
const form: FormDefinition = {
  key: 'syn.grid',
  version: 1,
  sections: [
    {
      key: 's',
      label: 'S',
      fields: [
        {
          key: 'deprivation',
          label: 'Deprivation',
          type: 'grid',
          addLabel: 'Add',
          columns: [{ key: 'factor', label: 'Factor', type: 'text' }, death],
        },
      ],
    },
  ],
};

describe('grid column shown per row (increment 183, FD 11 deprivation)', () => {
  it('a cell that does not apply to its row is neither shown nor validated', () => {
    expect(cellShown(death, { factor: 'absence' })).toBe(false);
    expect(cellShown(death, { factor: 'death' })).toBe(true);
    expect(validateResponse(form, { deprivation: [{ factor: 'absence' }] })).toEqual([]);
    expect(validateResponse(form, { deprivation: [{ factor: 'death' }] }).map((e) => e.code)).toEqual([
      'REQUIRED',
    ]);
  });
});
