import type { DecisionTable } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { deriveFacts, liveDecision } from './facts.js';
import { type FormDefinition, validateResponse } from './form.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const table: DecisionTable = {
  key: 'synthetic.decision',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['danger', 'signed'],
  outputs: ['decision'],
  rules: [
    { id: 'unsigned', when: [{ eq: true }, { eq: false }], then: { decision: 'unsafe' } },
    { id: 'plan', when: [{ eq: true }, { any: true }], then: { decision: 'plan' } },
    { id: 'safe', when: [{ any: true }, { any: true }], then: { decision: 'safe' } },
  ],
};

// Synthetic form shaped like the SAFE-C safety plan (increment 146).
const form: FormDefinition = {
  key: 'synthetic.plan',
  version: 1,
  facts: {
    danger: { anyOf: ['d1', 'd2'], equals: 'yes' },
    signed: {
      signedByAll: { grid: 'signers', signature: 'sig', notSigning: ['refused'], counts: [] },
    },
  },
  sections: [
    {
      key: 's',
      label: 'Plan',
      fields: [
        { key: 'd1', label: '1. First danger', type: 'radio' },
        { key: 'd2', label: '2. Second danger', type: 'radio' },
        { key: 'help', label: 'Responses', type: 'guidance', items: ['One', 'Two'] },
        {
          key: 'decision',
          label: 'Decision',
          type: 'decision',
          decision: { table: table.key, output: 'decision', manual: ['unsafe'], resolved: table },
        },
        {
          key: 'plan',
          label: 'Safety plan',
          type: 'grid',
          rowsFrom: { fields: ['d1', 'd2'], equals: 'yes', label: 'Danger' },
          columns: [
            { key: 'action', label: 'Action', type: 'textarea', required: true },
            {
              key: 'who',
              label: 'Responsible parties',
              type: 'textarea',
              required: true,
              requiredMessage: 'Please enter Responsible Parties',
            },
            { key: 'by', label: 'Date', type: 'date', required: true },
          ],
        },
        {
          key: 'signers',
          label: 'Signatures',
          type: 'grid',
          addLabel: '+ ADD ANOTHER',
          minRows: 1,
          visibleWhen: { anyOf: ['d1', 'd2'], equals: 'yes' },
          columns: [
            { key: 'name', label: 'Name', type: 'text' },
            {
              key: 'sig',
              label: 'Signature',
              type: 'signature',
              required: true,
              requiredUnless: ['refused'],
            },
            { key: 'refused', label: 'Refuse to Sign', type: 'checkbox' },
          ],
        },
      ],
    },
  ],
};

const row = { source: 'd2', action: 'SYN action', who: 'SYN parent', by: '2026-11-30' };

describe('form engine grids, signatures and decisions (increment 146)', () => {
  it('generates one plan row per danger answered yes and checks each cell', () => {
    const errors = validateResponse(form, { d1: 'no', d2: 'yes', plan: [], signers: [{ sig: PNG }] });
    expect(errors.map((e) => e.field)).toEqual(['plan.d2.action', 'plan.d2.who', 'plan.d2.by']);
    expect(errors[1]?.message).toBe('Please enter Responsible Parties');
    expect(validateResponse(form, { d1: 'no', d2: 'yes', plan: [row], signers: [{ sig: PNG }] })).toEqual([]);
  });

  it('rejects a plan row for a danger that is not yes, and bad cells', () => {
    const errors = validateResponse(form, {
      d1: 'no',
      d2: 'yes',
      plan: [row, { ...row, source: 'd1' }],
      signers: [{ sig: 'not a picture', extra: 'x' }],
    });
    expect(errors.map((e) => e.field)).toEqual(['plan', 'signers.0.extra', 'signers.0.sig']);
  });

  it('needs a signer row, and a signature unless the row is marked refused', () => {
    expect(
      validateResponse(form, { d1: 'yes', plan: [{ ...row, source: 'd1' }], signers: [] })[0],
    ).toMatchObject({ field: 'signers', code: 'REQUIRED' });
    const refused = { d1: 'yes', plan: [{ ...row, source: 'd1' }], signers: [{ refused: true }] };
    expect(validateResponse(form, refused)).toEqual([]);
    expect(validateResponse(form, { ...refused, signers: [{ refused: false }] })[0]?.field).toBe(
      'signers.0.sig',
    );
  });

  it('skips the signers when no danger is yes, and refuses a worker choice that is not manual', () => {
    expect(validateResponse(form, { d1: 'no', d2: 'no' })).toEqual([]);
    expect(validateResponse(form, { d1: 'no', decision: 'safe' })[0]?.field).toBe('decision');
  });

  it('derives facts: only a drawn signature counts; a row still to sign does not block the live view', () => {
    expect(deriveFacts(form, { d1: 'yes', signers: [{ sig: PNG }] })).toEqual({ danger: true, signed: true });
    expect(deriveFacts(form, { d1: 'yes', signers: [{}] }).signed).toBe(true);
    expect(deriveFacts(form, { d1: 'yes', signers: [{ refused: true }] }).signed).toBe(false);
    expect(deriveFacts(form, { d1: 'yes', signers: [] }).signed).toBe(false);
  });

  it('shows the decision live from the table, or the worker choice', () => {
    const field = form.sections[0]!.fields.find((f) => f.key === 'decision')!;
    expect(liveDecision(form, field, { d1: 'no', d2: 'no', signers: [] })).toBe('safe');
    expect(liveDecision(form, field, { d1: 'yes', signers: [{}] })).toBe('plan');
    expect(liveDecision(form, field, { d1: 'yes', signers: [{ refused: true }] })).toBe('unsafe');
    expect(liveDecision(form, field, { d1: 'no', decision: 'unsafe' })).toBe('unsafe');
  });
});
