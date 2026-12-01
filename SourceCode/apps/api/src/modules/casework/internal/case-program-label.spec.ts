import { describe, expect, it } from 'vitest';
import { caseProgramOf, type ProgramLabelRule } from './case-program-label.js';
import { activationRule } from './guardianship-activation.js';

const RULES: Record<string, ProgramLabelRule> = {
  'guardianship-assistance': { include: true, order: 1, code: 'GA' },
  'out-of-home': { include: true, order: 2, code: 'OOH' },
  'auxiliary-services': { include: false, order: 99, code: '' },
};
const rule = (area: string) => RULES[area] ?? { include: false, order: 99, code: '' };

/** Increment 276 (GAP3-18, GAP3-19, GAP4-23): the case program label and the activation rule. */
describe('case program label (increment 276)', () => {
  it('lists the guardianship assistance program before the case program, with the combined code', () => {
    expect(caseProgramOf('out-of-home', ['guardianship-assistance', 'auxiliary-services'], rule)).toEqual({
      programAreas: ['guardianship-assistance', 'out-of-home'],
      programCode: 'GA/OOH',
    });
  });

  it('keeps the case program alone when no included program is open, and lists each area once', () => {
    expect(caseProgramOf('out-of-home', ['out-of-home', 'auxiliary-services'], rule)).toEqual({
      programAreas: ['out-of-home'],
      programCode: 'OOH',
    });
    expect(caseProgramOf('in-home-services', [], rule)).toEqual({
      programAreas: ['in-home-services'],
      programCode: '',
    });
  });

  it('reads the activation rule outputs, with "other" when no end reason is given', () => {
    expect(
      activationRule({
        activate: true,
        programArea: 'guardianship-assistance',
        subProgramArea: '',
        endProgramArea: 'out-of-home',
        endReason: '',
      }),
    ).toEqual({
      activate: true,
      programArea: 'guardianship-assistance',
      subProgramArea: null,
      endProgramArea: 'out-of-home',
      endReason: 'other',
    });
    expect(activationRule(undefined).activate).toBe(false);
  });
});
