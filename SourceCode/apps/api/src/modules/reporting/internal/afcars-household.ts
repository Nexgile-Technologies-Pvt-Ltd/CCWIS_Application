import type { ProviderHousehold } from '../../provider/provider.api.js';
import type { AfcarsMapper, ElementError } from './afcars-types.js';

type Err = (element: string, kind: ElementError['kind'], message: string) => void;
type Member = ProviderHousehold['members'][number];

/** Federal race categories (1355.44(b)(7), (e)(11)–(e)(16), (h)(5)–(h)(10)). */
export const FEDERAL_RACES = [
  'American Indian or Alaska Native',
  'Asian',
  'Black or African American',
  'Native Hawaiian or Other Pacific Islander',
  'White',
  'Unknown',
  'Declined',
];

/** The first and second caregivers in the home on the day, in that order. */
export function caregiversOn(h: ProviderHousehold, on: string): Member[] {
  return h.members
    .filter((m) => m.caregiverPosition && m.fromOn <= on && (!m.toOn || m.toOn >= on))
    .sort((a, b) => (a.caregiverPosition ?? 9) - (b.caregiverPosition ?? 9))
    .slice(0, 2);
}

/** One caregiver's birth, tribal membership, race, ethnicity and sex, through the mapping. */
function caregiverFacts(
  m: Member,
  map: AfcarsMapper,
  err: Err,
  element: string,
  who: string,
  fullBirthDate: boolean,
) {
  const missing = (what: string) => err(element, 'missing', `The ${who}'s ${what} is not recorded.`);
  if (!m.birthDate) missing('date of birth');
  if (!m.tribalMembership) missing('tribal membership');
  if (m.races.length === 0) missing('race');
  if (!m.ethnicity) missing('Hispanic or Latino ethnicity');
  const races = m.races.map((r) => map('b.7', r)?.value ?? null);
  for (const [i, r] of races.entries())
    if (!r) err(element, 'invalid', `The ${who}'s race "${m.races[i]}" has no federal mapping.`);
  const sex = m.sex ? (map('b.2', m.sex)?.value ?? null) : null;
  // As for the child (Q31-3): AFCARS takes male or female only.
  if (!sex) missing('sex (male or female)');
  return {
    birth: m.birthDate ? (fullBirthDate ? m.birthDate : m.birthDate.slice(0, 4)) : null,
    tribal: m.tribalMembership ? (map('parent.tribal', m.tribalMembership)?.value ?? null) : null,
    race: races.length
      ? Object.fromEntries(FEDERAL_RACES.map((r) => [r, races.includes(r) ? 'yes' : 'no']))
      : null,
    ethnicity: m.ethnicity ? (map('b.8', m.ethnicity)?.value ?? null) : null,
    sex,
  };
}

/**
 * AFCARS 1355.44(e)(7)–(e)(18) for a living arrangement in a foster family home (Q38-1; increment
 * 56): the household's marital status, the child's relationship (the home's kin attribute), and the
 * first and second foster parents on the day the arrangement began, from the provider household.
 */
export function fosterParentElements(
  h: ProviderHousehold | undefined,
  on: string,
  map: AfcarsMapper,
  err: Err,
) {
  // Q56-1 (increment 67): relative or not is the home's kin attribute from the provider product.
  const relationship = h ? (h.kin ? 'relative' : 'non-relative') : null;
  const e8 = relationship ? (map('e.8', relationship)?.value ?? null) : null;
  if (relationship && !e8)
    err('e.7', 'invalid', `Relationship "${relationship}" has no federal mapping for (e)(8).`);
  if (!h) {
    err('e.7', 'missing', `No household is recorded for the foster family home of ${on}.`);
    return { e7: null, e8, parent1: null, parent2: null };
  }
  const e7 = h.maritalStatus ? (map('e.7', h.maritalStatus)?.value ?? null) : null;
  if (!h.maritalStatus)
    err('e.7', 'missing', `The foster parents' marital status for ${on} is not recorded.`);
  else if (!e7) err('e.7', 'invalid', `Marital status "${h.maritalStatus}" has no federal mapping.`);
  const [first, second] = caregiversOn(h, on);
  if (!first) err('e.7', 'missing', `No foster parent is recorded in the home on ${on}.`);
  return {
    e7,
    e8,
    parent1: first ? caregiverFacts(first, map, err, 'e.7', 'first foster parent', false) : null,
    parent2: second ? caregiverFacts(second, map, err, 'e.7', 'second foster parent', false) : null,
  };
}

/**
 * AFCARS 1355.44(h)(3)–(h)(12): the adoptive parents or guardians, the first and second caregivers
 * of the adoptive or guardianship home on the day of the exit (Q38-1; increment 56).
 */
export function adoptiveParentElements(
  h: ProviderHousehold | undefined,
  on: string,
  kind: 'adoption' | 'guardianship',
  map: AfcarsMapper,
  err: Err,
) {
  const who = kind === 'adoption' ? 'adoptive parent' : 'guardian';
  if (!h) {
    err('h.3', 'missing', `No household is recorded for the ${kind} home.`);
    return { parent1: null, parent2: null };
  }
  const [first, second] = caregiversOn(h, on);
  if (!first) err('h.3', 'missing', `No ${who} is recorded in the home on ${on}.`);
  return {
    parent1: first ? caregiverFacts(first, map, err, 'h.3', `first ${who}`, true) : null,
    parent2: second ? caregiverFacts(second, map, err, 'h.3', `second ${who}`, true) : null,
  };
}
