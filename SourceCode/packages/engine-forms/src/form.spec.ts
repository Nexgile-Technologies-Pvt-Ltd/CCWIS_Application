import { describe, expect, it } from 'vitest';
import { type FormDefinition, validateResponse } from './form.js';

// Synthetic form; generated definitions from model2.json replace it in increment 1.
const reporter: FormDefinition = {
  key: 'synthetic.reporter',
  version: 1,
  sections: [
    {
      key: 'reporter',
      label: 'Reporter',
      fields: [
        { key: 'anonymous', label: 'Anonymous reporter', type: 'checkbox' },
        {
          key: 'name',
          label: 'Reporter name',
          type: 'text',
          required: true,
          maxLength: 80,
          visibleWhen: { field: 'anonymous', equals: false },
        },
        {
          key: 'relationship',
          label: 'Relationship',
          type: 'select',
          required: true,
          codeTable: 'reporter-relationship',
        },
        { key: 'reportedOn', label: 'Date reported', type: 'date', required: true },
        { key: 'childrenCount', label: 'Children in home', type: 'number', min: 0, max: 20 },
      ],
    },
  ],
};

const options = (table: string): string[] =>
  table === 'reporter-relationship' ? ['teacher', 'neighbour'] : [];

describe('form engine v0 conformance', () => {
  it('accepts a valid response', () => {
    const response = {
      anonymous: false,
      name: 'SYN Reporter',
      relationship: 'teacher',
      reportedOn: '2026-10-07',
      childrenCount: 2,
    };
    expect(validateResponse(reporter, response, options)).toEqual([]);
  });

  it('reports required fields, wrong types and disallowed options per field', () => {
    const errors = validateResponse(
      reporter,
      { anonymous: false, relationship: 'stranger', reportedOn: '07/10/2026', childrenCount: 21 },
      options,
    );
    expect(errors.map((e) => [e.field, e.code])).toEqual([
      ['name', 'REQUIRED'],
      ['relationship', 'INVALID'],
      ['reportedOn', 'INVALID'],
      ['childrenCount', 'INVALID'],
    ]);
  });

  it('skips hidden fields (progressive disclosure)', () => {
    const errors = validateResponse(
      reporter,
      { anonymous: true, relationship: 'neighbour', reportedOn: '2026-10-07' },
      options,
    );
    expect(errors).toEqual([]);
  });

  it('multiselect: a list of allowed keys; a field can depend on a value being included (increment 87)', () => {
    const def: FormDefinition = {
      key: 'syn.request',
      version: 1,
      sections: [
        {
          key: 's',
          label: 'S',
          fields: [
            { key: 'types', label: 'Types', type: 'multiselect', required: true, codeTable: 't' },
            {
              key: 'subtypes',
              label: 'Sub-types',
              type: 'multiselect',
              required: true,
              codeTable: 'st',
              visibleWhen: { field: 'types', includes: 'in-home' },
            },
          ],
        },
      ],
    };
    const opts = (t: string) => (t === 't' ? ['in-home', 'icpc'] : ['a', 'b']);
    expect(validateResponse(def, { types: [] }, opts).map((e) => e.code)).toEqual(['REQUIRED']);
    expect(validateResponse(def, { types: ['icpc'] }, opts)).toEqual([]);
    expect(validateResponse(def, { types: ['in-home'] }, opts).map((e) => e.field)).toEqual(['subtypes']);
    expect(validateResponse(def, { types: ['in-home'], subtypes: ['a'] }, opts)).toEqual([]);
    expect(validateResponse(def, { types: ['nope'] }, opts).map((e) => e.code)).toEqual(['INVALID']);
  });

  it('checkboxes: a required box must be ticked, unless another box of its group is (video 9, B-6)', () => {
    const def: FormDefinition = {
      key: 'syn.meeting',
      version: 1,
      sections: [
        {
          key: 's',
          label: 'S',
          fields: [
            {
              key: 'ftdm',
              label: 'Family Team Decision Meeting',
              type: 'checkbox',
              required: true,
              requiredUnless: ['qrtp', 'other'],
              requiredMessage: 'Please select at least one type of meeting',
            },
            {
              key: 'point',
              label: 'Key decision point',
              type: 'checkbox',
              requiredWhen: { field: 'ftdm', equals: true },
              requiredUnless: ['point2'],
            },
            { key: 'point2', label: 'Another key decision point', type: 'checkbox' },
            { key: 'qrtp', label: 'QRTP', type: 'checkbox' },
            { key: 'other', label: 'Other', type: 'checkbox' },
            { key: 'agree', label: 'I agree', type: 'checkbox', required: true },
          ],
        },
      ],
    };
    const errors = (r: Record<string, boolean>) => validateResponse(def, r).map((e) => [e.field, e.message]);
    expect(errors({ ftdm: false, qrtp: false, other: false, agree: false })).toEqual([
      ['ftdm', 'Please select at least one type of meeting'],
      ['agree', 'I agree is required'],
    ]);
    // An untouched box (no answer) is missing too; a ticked box of the group waives the first one.
    expect(errors({ agree: true })).toEqual([['ftdm', 'Please select at least one type of meeting']]);
    expect(errors({ other: true, agree: true })).toEqual([]);
    // The first box ticked needs one of its points; either point will do.
    expect(errors({ ftdm: true, agree: true })).toEqual([['point', 'Key decision point is required']]);
    expect(errors({ ftdm: true, point2: true, agree: true })).toEqual([]);
    expect(errors({ ftdm: true, point: true, agree: true })).toEqual([]);
  });
});
