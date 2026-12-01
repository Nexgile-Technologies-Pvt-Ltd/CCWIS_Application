import { describe, expect, it } from 'vitest';
import {
  adoptionAgreementProblems,
  adoptionCompletionCriteria,
  adoptionTermProblems,
} from './adoption-subsidy-rules.js';
import { mergeSignatures } from './subsidy-agreement-rules.js';
import { ADOPTION_SIGNER_LABELS } from './adoption-subsidy-rules.js';

const signed = { method: 'typed' as const, typedName: 'SYN Signer', capturedAt: 'x', capturedBy: 'y' };
const complete = {
  agreementType: 'title-iv-e-adoption',
  startOn: '2026-11-03',
  endOn: '2032-09-14',
  provider1RefId: 'p1',
  placedBy: 'title-iv-e-agency',
  signer1SignedOn: '2026-08-01',
  directorSignedOn: '2026-08-01',
  signatures: { signer1: signed, director: signed },
};

/** Increment 282 (ADP3-23…3-30; D7): the adoption subsidy agreement's guards, pure. */
describe('adoption subsidy agreement rules', () => {
  it('a complete agreement passes every guard; parent 2 is never required', () => {
    expect(adoptionAgreementProblems(complete, true)).toEqual([]);
    expect(adoptionCompletionCriteria([]).every((c) => c.met)).toBe(true);
  });

  it('names each missing field under its guard, "Child placed by" included (D7)', () => {
    const p = adoptionAgreementProblems(
      {
        ...complete,
        agreementType: null,
        startOn: null,
        provider1RefId: null,
        placedBy: null,
        directorSignedOn: null,
        signatures: {},
      },
      false,
    );
    expect(p.map((x) => `${x.guard}:${x.field}`)).toEqual([
      'required-fields:startOn',
      'required-fields:agreementType',
      'required-fields:provider1RefId',
      'required-fields:placedBy',
      'signer-dates:directorSignedOn',
      'signatures:signatures.signer1',
      'signatures:signatures.director',
    ]);
    const criteria = adoptionCompletionCriteria(p);
    expect(criteria.map((c) => c.met)).toEqual([false, false, false]);
    expect(adoptionAgreementProblems(complete, false)[0]).toMatchObject({
      field: 'agreementType',
      message: 'This agreement type is not for adoption.',
    });
  });

  it('a save refuses future signature and offer dates and a start after the 18th birthday', () => {
    const p = adoptionTermProblems(
      { signer2SignedOn: '2026-12-01', offerAcceptedOn: '2026-12-01', startOn: '2033-01-01' },
      '2032-09-14',
      '2026-11-12',
    );
    expect(p.map((x) => `${x.field}:${x.code}`)).toEqual([
      'signer2SignedOn:IN_FUTURE',
      'offerAcceptedOn:IN_FUTURE',
      'startOn:AFTER_END',
    ]);
    expect(adoptionTermProblems({ startOn: '2026-12-01' }, '2032-09-14', '2026-11-12')).toEqual([]);
  });

  it('signature messages name the adoptive parents', () => {
    const merged = mergeSignatures(
      {},
      { signer2: { method: 'typed', typedName: 'x' } },
      'at',
      'by',
      ADOPTION_SIGNER_LABELS,
    );
    expect(merged.problems[0]!.message).toBe('Type the full name of adoptive parent 2.');
  });
});
