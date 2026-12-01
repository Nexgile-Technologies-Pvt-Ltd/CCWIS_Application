import { describe, expect, it } from 'vitest';
import { matchesSearch, type SearchCandidate } from './provider-search.js';

const home: SearchCandidate = {
  name: 'SYN Family Home Aspen',
  externalId: 'SYN-PRV-1',
  type: 'foster-home',
  county: 'Demo County',
  attributes: { sector: 'public', zip: '55101', youngestAge: 2, oldestAge: 12, genders: ['female'] },
  people: [{ givenName: 'Avery Lee', familyName: 'Aspenfield' }],
};

describe('Increment 189 (OOH-28): CJAMS Search Provider criteria', () => {
  it('empty criteria match', () => expect(matchesSearch(home, {})).toBe(true));

  it('a public provider is found by a caregiver name, a private one by its name', () => {
    expect(matchesSearch(home, { sector: 'public', firstName: 'avery', lastName: 'aspen' })).toBe(true);
    expect(matchesSearch(home, { firstName: 'Jordan' })).toBe(false);
    expect(matchesSearch(home, { sector: 'private' })).toBe(false);
    expect(matchesSearch(home, { providerName: 'aspen' })).toBe(true);
  });

  it('structure, local department, zip, provider ID', () => {
    expect(matchesSearch(home, { structure: 'group-home' })).toBe(false);
    expect(matchesSearch(home, { localDepartment: 'demo county' })).toBe(true);
    expect(matchesSearch(home, { zip: '551' })).toBe(true);
    expect(matchesSearch(home, { zip: '552' })).toBe(false);
    expect(matchesSearch(home, { providerId: 'syn-prv-1' })).toBe(true);
  });

  it('the age band must overlap the ages accepted; gender must be accepted', () => {
    expect(matchesSearch(home, { youngestAge: 10, oldestAge: 15 })).toBe(true);
    expect(matchesSearch(home, { youngestAge: 13 })).toBe(false);
    expect(matchesSearch(home, { oldestAge: 1 })).toBe(false);
    expect(matchesSearch(home, { gender: 'male' })).toBe(false);
    expect(matchesSearch({ ...home, attributes: {} }, { gender: 'male', youngestAge: 13 })).toBe(true);
  });

  it('increment 250 (B6): placement structure, agency office and Choose Age', () => {
    const offered = {
      ...home,
      attributes: {
        ...home.attributes,
        placementStructures: ['regular-foster-care'],
        agencyOffice: 'North Office',
      },
    };
    expect(matchesSearch(offered, { placementStructure: 'regular-foster-care' })).toBe(true);
    expect(matchesSearch(offered, { placementStructure: 'group-home' })).toBe(false);
    expect(matchesSearch(home, { placementStructure: 'regular-foster-care' })).toBe(false);
    expect(matchesSearch(offered, { agencyOffice: 'north office' })).toBe(true);
    expect(matchesSearch(offered, { agencyOffice: 'Demo County' })).toBe(false);
    // Without an office from the provider product, the county stands in for it.
    expect(matchesSearch(home, { agencyOffice: 'demo county' })).toBe(true);
    expect(matchesSearch(home, { age: 2 })).toBe(true);
    expect(matchesSearch(home, { age: 12 })).toBe(true);
    expect(matchesSearch(home, { age: 1 })).toBe(false);
    expect(matchesSearch(home, { age: 13 })).toBe(false);
    expect(matchesSearch({ ...home, attributes: {} }, { age: 17 })).toBe(true);
  });

  it('child characteristics and bundled services must be offered', () => {
    expect(matchesSearch(home, { childCharacteristic: 'sibling-group' })).toBe(false);
    const offered = { ...home, attributes: { ...home.attributes, bundledServices: ['respite'] } };
    expect(matchesSearch(offered, { bundledService: 'respite' })).toBe(true);
  });
});
