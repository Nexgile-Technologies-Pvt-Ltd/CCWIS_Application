import type { CasePerson } from '@/core/api/types';
import { homeForTask, homeOf, milesBetween, milesText } from './geo';

const person = (personId: string, addresses: CasePerson['addresses']): CasePerson => ({
  personId,
  roles: [],
  person: null,
  addresses,
});
const at = (line: string, latitude: number | null, longitude: number | null, confidential = false) => ({
  line,
  city: 'Springfield',
  state: 'IL',
  postalCode: '62704',
  confidential,
  current: true,
  latitude,
  longitude,
});

describe('distances for tasks and homes (MOB-GEO-02, MOB-GEO-03; C19)', () => {
  it('measures the great-circle distance in miles', () => {
    // One degree of latitude along a meridian: 2 * pi * 3958.8 / 360 miles.
    expect(milesBetween({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 })).toBeCloseTo((2 * Math.PI * 3958.8) / 360, 6);
    const a = { latitude: 39.799, longitude: -89.644 };
    const b = { latitude: 39.742, longitude: -89.601 };
    expect(milesBetween(a, a)).toBe(0);
    expect(milesBetween(a, b)).toBeCloseTo(milesBetween(b, a), 12);
  });

  it('writes short distances to a tenth of a mile and longer ones in whole miles', () => {
    expect(milesText(0.44)).toBe('0.4 mi');
    expect(milesText(9.94)).toBe('9.9 mi');
    expect(milesText(12.6)).toBe('13 mi');
  });

  it('a home is a current address with a location, never a confidential one', () => {
    expect(homeOf(person('p1', [at('418 Juniper Lane', 39.799, -89.644)]))).toEqual({ latitude: 39.799, longitude: -89.644, line: '418 Juniper Lane' });
    expect(homeOf(person('p2', [at('77 Orchard Court', 39.7, -89.6, true)]))).toBeNull();
    expect(homeOf(person('p3', [at('22 Birch Avenue', null, null)]))).toBeNull();
    expect(homeOf(person('p4', undefined))).toBeNull();
  });

  it('a task is at its person’s home, else the first home on the case', () => {
    const people = [person('mother', [at('418 Juniper Lane', 39.799, -89.644)]), person('child', [at('640 Cedar Row', 39.742, -89.601)])];
    expect(homeForTask(people, 'child')).toEqual({ latitude: 39.742, longitude: -89.601 });
    expect(homeForTask(people, 'someone-else')).toEqual({ latitude: 39.799, longitude: -89.644 });
    expect(homeForTask([person('x', [at('77 Orchard Court', 1, 1, true)])])).toBeNull();
  });
});
