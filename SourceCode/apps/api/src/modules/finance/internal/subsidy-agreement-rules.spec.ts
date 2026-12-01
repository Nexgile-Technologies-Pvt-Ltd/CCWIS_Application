import { describe, expect, it } from 'vitest';
import {
  agreementProblems,
  completionCriteria,
  mergeSignatures,
  SIGNATURE_MESSAGE,
  signed,
} from './subsidy-agreement-rules.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const complete = {
  agreementType: 'title-iv-e-guardianship',
  endOn: '2034-03-01',
  signer1SignedOn: '2025-01-27',
  directorSignedOn: '2025-01-27',
  signatures: {
    signer1: { method: 'drawn' as const, dataUrl: PNG, capturedAt: 'x', capturedBy: 'u' },
    director: { method: 'typed' as const, typedName: 'SYN Designee', capturedAt: 'x', capturedBy: 'u' },
  },
};

/** Increment 274 (GAP1-33…1-36, GAP1-47; D2): the guardianship agreement's submit guards. */
describe('guardianship agreement guards', () => {
  it('a complete agreement meets every guard', () => {
    const p = agreementProblems(complete, true, []);
    expect(p).toEqual([]);
    expect(completionCriteria(p).map((c) => c.met)).toEqual([true, true, true]);
  });

  it('names each missing field under its guard; guardian two is optional', () => {
    const p = agreementProblems(
      { agreementType: null, endOn: null, signer1SignedOn: null, directorSignedOn: null, signatures: {} },
      false,
      [{ field: 'tanf', code: 'REQUIRED', message: 'Required' }],
    );
    expect(p.map((x) => [x.guard, x.field])).toEqual([
      ['required-fields', 'agreementType'],
      ['required-fields', 'endOn'],
      ['required-fields', 'checklist.tanf'],
      ['signer-dates', 'signer1SignedOn'],
      ['signer-dates', 'directorSignedOn'],
      ['signatures', 'signatures.signer1'],
      ['signatures', 'signatures.director'],
    ]);
    expect(p.find((x) => x.field === 'signatures.director')?.message).toBe(SIGNATURE_MESSAGE);
    expect(completionCriteria(p).every((c) => !c.met)).toBe(true);
  });

  it("refuses another program's agreement type", () => {
    expect(agreementProblems(complete, false, [])[0]).toMatchObject({
      field: 'agreementType',
      message: 'This agreement type is not for guardianship.',
    });
  });

  it('merges signatures: kept when left out, cleared by null, stamped when new', () => {
    const first = mergeSignatures({}, { signer1: { method: 'drawn', dataUrl: PNG } }, 'T1', 'U1');
    expect(first.problems).toEqual([]);
    expect(first.signatures.signer1).toEqual({
      method: 'drawn',
      dataUrl: PNG,
      capturedAt: 'T1',
      capturedBy: 'U1',
    });
    const same = mergeSignatures(
      first.signatures,
      { signer1: { method: 'drawn', dataUrl: PNG } },
      'T2',
      'U2',
    );
    expect(same.signatures.signer1?.capturedAt).toBe('T1');
    const typed = mergeSignatures(
      first.signatures,
      { director: { method: 'typed', typedName: ' SYN Designee ' } },
      'T3',
      'U3',
    );
    expect(typed.signatures).toMatchObject({
      signer1: { dataUrl: PNG },
      director: { typedName: 'SYN Designee' },
    });
    expect(
      mergeSignatures(typed.signatures, { signer1: null }, 'T4', 'U4').signatures.signer1,
    ).toBeUndefined();
    expect(signed(typed.signatures.director)).toBe(true);
    expect(signed(undefined)).toBe(false);
  });

  it('refuses a drawing that is not a PNG and a typed name that is too short', () => {
    const bad = mergeSignatures(
      {},
      {
        signer1: { method: 'drawn', dataUrl: 'data:text/html;base64,AAAA' },
        director: { method: 'typed', typedName: 'x' },
      },
      'T',
      'U',
    );
    expect(bad.problems.map((p) => p.field)).toEqual(['signatures.signer1', 'signatures.director']);
    expect(bad.signatures).toEqual({});
  });
});
