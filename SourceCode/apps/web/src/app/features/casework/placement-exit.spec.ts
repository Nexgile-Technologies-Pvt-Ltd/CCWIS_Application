import { describe, expect, it } from 'vitest';
import type { PlacementExitOptions } from '../../core/api/ccwis-api';
import {
  EXIT_REQUIRED,
  type ExitForm,
  exitMaxOn,
  exitProblems,
  exitReasonsFor,
  exitTypeOf,
} from './placement-exit';

/** Increment 266 (GAP2-31, GAP4-26, GAP4-27, ADP4-11): the Exit form's rules. Synthetic data only. */
const OPTIONS: PlacementExitOptions = {
  types: [
    { key: 'change-of-placement', endsRemoval: false, confirm: false, reasons: ['child-needs', 'other'] },
    { key: 'change-of-structure', endsRemoval: false, confirm: false, reasons: ['structure-change'] },
    {
      key: 'permanently-leaving',
      endsRemoval: true,
      confirm: true,
      reasons: ['custody-guardianship-relative', 'adoption-non-relative', 'reunification'],
    },
    { key: 'agency-added', endsRemoval: false, confirm: false, reasons: [] },
  ],
  today: '2026-11-11',
  earliestOn: '2026-01-16',
  agreementStartOn: null,
  justification: 'SYN: relative home',
};
const ALL = [
  'adoption-non-relative',
  'reunification',
  'custody-guardianship-relative',
  'child-needs',
  'other',
];
const form = (over: Partial<ExitForm> = {}): ExitForm => ({
  exitOn: '2026-11-03',
  exitTime: '11:30',
  exitType: 'permanently-leaving',
  exitReason: 'adoption-non-relative',
  comments: '',
  transferAgency: '',
  justification: 'SYN: relative home',
  luggage: 'yes',
  luggageComments: '',
  ...over,
});

describe('placement exit form (increment 266)', () => {
  it('offers the reasons of the chosen exit type only, after a type is chosen', () => {
    expect(exitReasonsFor(OPTIONS, '', ALL)).toEqual([]);
    expect(exitReasonsFor(OPTIONS, 'permanently-leaving', ALL)).toEqual([
      'custody-guardianship-relative',
      'adoption-non-relative',
      'reunification',
    ]);
    // A reason the agency list lacks is left out; a type without a list offers every reason.
    expect(exitReasonsFor(OPTIONS, 'change-of-structure', ALL)).toEqual([]);
    expect(exitReasonsFor(OPTIONS, 'agency-added', ALL)).toEqual(ALL);
    expect(exitTypeOf(OPTIONS, 'permanently-leaving')).toMatchObject({ endsRemoval: true, confirm: true });
  });

  it('allows no future date, nor one after the subsidy agreement start', () => {
    expect(exitMaxOn(null)).toBeNull();
    expect(exitMaxOn(OPTIONS)).toBe('2026-11-11');
    expect(exitMaxOn({ ...OPTIONS, agreementStartOn: '2026-11-03' })).toBe('2026-11-03');
    expect(exitMaxOn({ ...OPTIONS, agreementStartOn: '2027-01-01' })).toBe('2026-11-11');
    expect(exitProblems(form({ exitOn: '2026-11-12' }), OPTIONS, ALL).exitOn).toBe(
      'The exit date cannot be in the future.',
    );
    expect(
      exitProblems(form({ exitOn: '2026-11-04' }), { ...OPTIONS, agreementStartOn: '2026-11-03' }, ALL)
        .exitOn,
    ).toMatch(/after the subsidy agreement start \(2026-11-03\)/);
    expect(exitProblems(form({ exitOn: '2025-12-31' }), OPTIONS, ALL).exitOn).toMatch(/before the placement/);
  });

  it('requires the date, time, type, reason, least restrictive explanation and luggage', () => {
    expect(exitProblems(form(), OPTIONS, ALL)).toEqual({});
    const empty = exitProblems(
      form({ exitOn: '', exitTime: '', exitType: '', exitReason: '', justification: ' ', luggage: '' }),
      OPTIONS,
      ALL,
    );
    expect(empty).toEqual({
      exitOn: EXIT_REQUIRED.exitOn,
      exitTime: EXIT_REQUIRED.exitTime,
      exitType: EXIT_REQUIRED.exitType,
      justification: EXIT_REQUIRED.justification,
      luggage: 'Please select if the child had luggage before their removal was exited.',
    });
    // The reason is asked once a type is chosen, and must be one the type offers.
    expect(exitProblems(form({ exitReason: '' }), OPTIONS, ALL).exitReason).toBe(EXIT_REQUIRED.exitReason);
    expect(exitProblems(form({ exitReason: 'child-needs' }), OPTIONS, ALL).exitReason).toBe(
      EXIT_REQUIRED.exitReason,
    );
  });
});
