import { describe, expect, it } from 'vitest';
import type { ProviderHousehold } from '../../provider/provider.api.js';
import { adoptiveParentElements, caregiversOn, fosterParentElements } from './afcars-household.js';
import type { AfcarsMapper, ElementError } from './afcars-types.js';

const MAP: Record<string, string> = {
  'e.7:married-couple': 'Married couple',
  'e.8:relative': 'Relative',
  'b.2:f': 'female',
  'b.2:m': 'male',
  'b.7:white': 'White',
  'b.8:not-hispanic': 'no',
  'parent.tribal:no': 'no',
};
const map: AfcarsMapper = (element, code) =>
  MAP[`${element}:${code}`] ? { value: MAP[`${element}:${code}`]!, fosterFamilyHome: '' } : null;

const member = (position: number | null, fromOn: string, toOn: string | null, sex = 'f') => ({
  caregiverPosition: position,
  birthDate: '1980-04-04',
  sex,
  races: ['white'],
  ethnicity: 'not-hispanic',
  tribalMembership: 'no',
  fromOn,
  toOn,
});
const home: ProviderHousehold = {
  providerId: 'SYN-home',
  kin: true,
  maritalStatus: 'married-couple',
  members: [
    member(2, '2015-01-01', '2026-03-31', 'm'),
    member(1, '2015-01-01', null),
    member(null, '2015-01-01', null),
    member(2, '2026-04-01', null, 'u'),
  ],
};

describe('AFCARS household elements (increment 56)', () => {
  it('picks the first and second caregivers in the home on the day', () => {
    expect(caregiversOn(home, '2026-02-01').map((m) => [m.caregiverPosition, m.sex])).toEqual([
      [1, 'f'],
      [2, 'm'],
    ]);
    expect(caregiversOn(home, '2026-05-01').map((m) => m.sex)).toEqual(['f', 'u']);
  });

  it('reports the foster parents with their facts, and an unknown sex as missing', () => {
    const errors: ElementError[] = [];
    const err = (element: string, kind: ElementError['kind'], message: string) =>
      errors.push({ element, kind, message });
    const e = fosterParentElements(home, '2026-05-01', map, err);
    expect(e).toMatchObject({
      e7: 'Married couple',
      e8: 'Relative',
      parent1: {
        birth: '1980',
        tribal: 'no',
        ethnicity: 'no',
        sex: 'female',
        race: { White: 'yes', Asian: 'no' },
      },
      parent2: { sex: null },
    });
    expect(errors.map((x) => `${x.element}:${x.kind}`)).toEqual(['e.7:missing']);
  });

  it('reports a home without a household as missing, and the adoptive parents with full birth dates', () => {
    const errors: string[] = [];
    const err = (element: string, kind: string) => errors.push(`${element}:${kind}`);
    expect(fosterParentElements(undefined, '2026-05-01', map, err)).toMatchObject({
      e7: null,
      parent1: null,
    });
    expect(adoptiveParentElements(home, '2026-02-01', 'adoption', map, err)).toMatchObject({
      parent1: { birth: '1980-04-04' },
      parent2: { sex: 'male' },
    });
    expect(errors).toEqual(['e.7:missing']);
  });
});
