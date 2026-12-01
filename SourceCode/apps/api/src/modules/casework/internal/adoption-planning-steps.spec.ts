import { describe, expect, it } from 'vitest';
import { conditionMet, given, incompleteRequired, subStepStates } from './adoption-planning-steps.js';

/** Increment 281: the completeness conditions of `casework.adoption-planning-complete`. */
describe('adoption planning sub-step conditions', () => {
  const efforts = 'effortsWithoutAssistance+effortsWithoutSubsidy|exceptionGranted+exceptionGrantedAt';

  it('an answer is given when ticked, filled in (rich text with words) or a list with a row', () => {
    expect(given(true)).toBe(true);
    expect(given(false)).toBe(false);
    expect(given('<p> </p>')).toBe(false);
    expect(given('<p>SYN</p>')).toBe(true);
    expect(given([])).toBe(false);
    expect(given([{ effortOn: '2026-01-01' }])).toBe(true);
    expect(given(0)).toBe(true);
    expect(given(null)).toBe(false);
  });

  it('alternatives, all-of and facts', () => {
    expect(conditionMet(efforts, { exceptionGranted: true }, {})).toBe(false);
    expect(conditionMet(efforts, { exceptionGranted: true, exceptionGrantedAt: '2026-01-01T09:00' }, {})).toBe(
      true,
    );
    expect(conditionMet(efforts, { effortsWithoutAssistance: true, effortsWithoutSubsidy: [{}] }, {})).toBe(true);
    expect(conditionMet('planBeginOn;history', { planBeginOn: '2026-01-01' }, {})).toBe(false);
    expect(conditionMet('@aca-approved', {}, { 'aca-approved': true })).toBe(true);
    expect(conditionMet('', {}, {})).toBe(true);
  });

  it('only required sub-steps block, except the ones named', () => {
    const states = subStepStates(
      [
        { key: 'efforts', order: 1, label: 'Adoption efforts', required: true, condition: efforts },
        { key: 'aca', order: 4, label: 'ACA', required: false, condition: '@aca-approved' },
        { key: 'disclosure', order: 5, label: 'Disclosure', required: true, condition: '@disclosure-answered' },
      ],
      {},
      {},
    );
    expect(incompleteRequired(states, ['disclosure']).map((s) => s.key)).toEqual(['efforts']);
  });
});
