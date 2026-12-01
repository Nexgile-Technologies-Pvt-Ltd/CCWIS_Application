import { describe, expect, it } from 'vitest';
import type { ProviderView } from '../../provider/provider.api.js';
import { placementFacts } from './placement-matching.js';

const home: ProviderView = {
  id: 'p1',
  externalId: 'SYN-PRV-1',
  name: 'SYN Kinship Home Rowan',
  type: 'kin-home',
  licenceStatus: 'licensed',
  capacity: 2,
  county: null,
  address: null,
  kin: true,
  phone: null,
  organizationName: null,
  primaryWorker: null,
  programName: null,
  preferred: false,
  category: null,
  sector: null,
  placementStructures: [],
  agencyOffice: null,
};

describe('Increment 250 (spec part B, B6): vacancy and kinship facts', () => {
  it('the vacancy must hold every child being placed', () => {
    expect(placementFacts(home, 1)).toEqual([]);
    expect(placementFacts(home, 2)).toEqual(['no-capacity']);
    expect(placementFacts(home, 1, { childPersonIds: ['c1', 'c2'], kinshipChildren: null })).toEqual([
      'no-capacity',
    ]);
  });

  it('a kinship home takes only the children approved for it; an unsent list is not checked', () => {
    const facts = (kinshipChildren: string[] | null, children = ['c1']) =>
      placementFacts(home, 0, { childPersonIds: children, kinshipChildren });
    expect(facts(null)).toEqual([]);
    expect(facts([])).toEqual(['kinship-no-children']);
    expect(facts(['c2'])).toEqual(['kinship-child-not-approved']);
    expect(facts(['c1'])).toEqual([]);
    expect(facts(['c1'], ['c1', 'c2'])).toEqual(['kinship-child-not-approved']);
    expect(
      placementFacts({ ...home, kin: false }, 0, { childPersonIds: ['c1'], kinshipChildren: [] }),
    ).toEqual([]);
  });
});
