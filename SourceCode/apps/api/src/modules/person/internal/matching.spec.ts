import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATCH_SETTINGS,
  DUPLICATE_THRESHOLD,
  jaroWinkler,
  matchScore,
  normaliseIdentifier,
} from './matching.js';

describe('person matching', () => {
  it('computes known Jaro-Winkler similarities', () => {
    expect(jaroWinkler('MARTHA', 'MARHTA')).toBeCloseTo(0.961, 3);
    expect(jaroWinkler('DIXON', 'DICKSONX')).toBeCloseTo(0.813, 3);
    expect(jaroWinkler('abc', 'abc')).toBe(1);
    expect(jaroWinkler('abc', 'xyz')).toBe(0);
  });

  it('scores an exact name and date of birth as a duplicate', () => {
    const p = { givenName: 'Avery', familyName: 'Testcase', birthDate: '2020-03-04' };
    expect(matchScore(p, p)).toBeGreaterThanOrEqual(DUPLICATE_THRESHOLD);
  });

  it('ranks a near spelling with the same birth month above a different person', () => {
    const query = { givenName: 'Avery', familyName: 'Testcase', birthDate: '2020-03-04' };
    const near = matchScore(query, { givenName: 'Averi', familyName: 'Testcasse', birthDate: '2020-03-19' });
    const other = matchScore(query, { givenName: 'Jordan', familyName: 'Example', birthDate: '1990-01-01' });
    expect(near).toBeGreaterThan(80);
    expect(near).toBeLessThan(DUPLICATE_THRESHOLD);
    expect(other).toBeLessThan(60);
  });

  // Increment 128: the weights are agency settings (person.matching).
  it('uses the agency weights when given, and the product defaults otherwise', () => {
    const query = { givenName: 'Avery', familyName: 'Testcase', birthDate: '2020-03-04' };
    const sameNameOtherDob = { givenName: 'Avery', familyName: 'Testcase', birthDate: '1990-01-01' };
    expect(matchScore(query, sameNameOtherDob)).toBe(
      matchScore(query, sameNameOtherDob, DEFAULT_MATCH_SETTINGS),
    );
    const dobHeavy = { ...DEFAULT_MATCH_SETTINGS, nameWeight: 0.4, dobWeight: 0.6 };
    expect(matchScore(query, sameNameOtherDob, dobHeavy)).toBeLessThan(matchScore(query, sameNameOtherDob));
  });

  it('compares identifiers without case or separators', () => {
    expect(normaliseIdentifier('syn-123 45.6')).toBe(normaliseIdentifier('SYN123456'));
  });
});
