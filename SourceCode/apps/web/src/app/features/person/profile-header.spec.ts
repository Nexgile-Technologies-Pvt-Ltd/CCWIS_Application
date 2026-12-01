import { describe, expect, it } from 'vitest';
import type { PersonProfile, SectionItem } from '../../core/api/person-types';
import { alertsFact, currentCounty, headerFacts, splitAlerts } from './profile-header';

const person = (over: Partial<PersonProfile> = {}): PersonProfile =>
  ({
    id: 'SYN-p1',
    version: 1,
    personNumber: 'P-26-00001',
    givenName: 'Avery',
    familyName: 'Synthetic',
    birthDate: '2015-04-01',
    birthDateEstimated: false,
    sex: 'female',
    relationships: [],
    sections: {},
    ...over,
  }) as unknown as PersonProfile;
const address = (fields: Record<string, unknown>): SectionItem =>
  ({ id: 'SYN-a1', version: 0, ...fields }) as SectionItem;
const label = (c: string) => `Label ${c}`;

describe('increment 255: the person profile header and rail', () => {
  it('splits the alerts into priority alerts with a section and flags', () => {
    const { priority, flags } = splitAlerts([
      { key: 'sealed', tone: 'warning', title: 'Read-only: sealed' },
      { key: 'missing-identity', tone: 'warning', title: 'Required profile answers missing', detail: 'Race' },
      { key: 'interpreter', tone: 'info', title: 'Interpreter needed' },
    ]);
    expect(priority).toEqual([
      {
        key: 'missing-identity',
        title: 'Required profile answers missing',
        detail: 'Race',
        section: 'overview',
      },
    ]);
    expect(flags.map((f) => f.key)).toEqual(['sealed', 'interpreter']);
  });

  it('county: from the current address; none when the section is left out or restricted', () => {
    expect(currentCounty(person(), label)).toBeNull();
    expect(
      currentCounty(person({ sections: { addresses: { restricted: true, items: [] } } }), label),
    ).toBeNull();
    const withAddresses = (items: SectionItem[]) =>
      person({ sections: { addresses: { restricted: false, items } } });
    expect(currentCounty(withAddresses([]), label)).toBe('Not recorded');
    expect(
      currentCounty(
        withAddresses([
          address({ county: 'north', isCurrent: false }),
          address({ county: 'south', isCurrent: true }),
        ]),
        label,
      ),
    ).toBe('Label south');
    expect(
      currentCounty(
        withAddresses([address({ county: 'south', isCurrent: true, toOn: '2026-01-01' })]),
        label,
      ),
    ).toBe('Not recorded');
    expect(
      currentCounty(
        withAddresses([address({ county: 'south', isCurrent: true, confidential: true })]),
        label,
      ),
    ).toBe('Confidential');
  });

  it('the alerts fact counts in words', () => {
    expect(alertsFact(0)).toBe('None');
    expect(alertsFact(1)).toBe('1 alert');
    expect(alertsFact(3)).toBe('3 alerts');
  });

  it('the fact strip: born with age, gender, Person ID, county only with a source, alerts', () => {
    const f = { personId: '101', date: (d: string) => `D ${d}`, age: '11 yrs', gender: 'Female', alerts: 2 };
    expect(headerFacts(person({ birthDateEstimated: true }), { ...f, county: 'Label south' })).toEqual([
      { label: 'Born', value: 'D 2015-04-01 (estimated) · 11 yrs' },
      { label: 'Gender', value: 'Female' },
      { label: 'Person ID', value: '101' },
      { label: 'County', value: 'Label south' },
      { label: 'Alerts', value: '2 alerts' },
    ]);
    const unknown = headerFacts(person({ birthDate: null }), { ...f, age: '', county: null, alerts: 0 });
    expect(unknown.map((m) => m.label)).toEqual(['Born', 'Gender', 'Person ID', 'Alerts']);
    expect(unknown[0]!.value).toBe('Not known');
  });
});
