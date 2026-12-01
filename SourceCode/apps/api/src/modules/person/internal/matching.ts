/**
 * Person matching (ADR-0008): Jaro-Winkler on names plus date-of-birth agreement. The weights and
 * thresholds are agency settings (decision table person.matching, increment 128); the defaults below
 * are the product defaults and the values used when a setting is missing.
 */
export function jaroWinkler(a: string, b: string): number {
  const s1 = a.toLowerCase();
  const s2 = b.toLowerCase();
  if (s1 === s2) return s1.length ? 1 : 0;
  const range = Math.max(0, Math.floor(Math.max(s1.length, s2.length) / 2) - 1);
  const m1 = new Array<boolean>(s1.length).fill(false);
  const m2 = new Array<boolean>(s2.length).fill(false);
  let matches = 0;
  for (let i = 0; i < s1.length; i++) {
    for (let j = Math.max(0, i - range); j < Math.min(s2.length, i + range + 1); j++) {
      if (!m2[j] && s1[i] === s2[j]) {
        m1[i] = m2[j] = true;
        matches++;
        break;
      }
    }
  }
  if (matches === 0) return 0;
  let k = 0;
  let transpositions = 0;
  for (let i = 0; i < s1.length; i++) {
    if (!m1[i]) continue;
    while (!m2[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }
  const jaro = (matches / s1.length + matches / s2.length + (matches - transpositions / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && s1[prefix] !== undefined && s1[prefix] === s2[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

export interface MatchInput {
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate?: string | null;
}

/** DOB agreement: exact 1, same year and month 0.8, same year 0.6, within a year 0.3, else 0. */
function dobScore(a?: string | null, b?: string | null): number | null {
  if (!a || !b) return null;
  if (a === b) return 1;
  if (a.slice(0, 7) === b.slice(0, 7)) return 0.8;
  if (a.slice(0, 4) === b.slice(0, 4)) return 0.6;
  return Math.abs(Number(a.slice(0, 4)) - Number(b.slice(0, 4))) <= 1 ? 0.3 : 0;
}

/** The matching settings (person.matching). */
export interface MatchSettings {
  readonly familyWeight: number;
  readonly nameWeight: number;
  readonly dobWeight: number;
  readonly nameOnlyFactor: number;
  /** A new person scoring at or above this against an existing one needs a recorded reason. */
  readonly duplicateThreshold: number;
  /** Candidates below this are not offered. */
  readonly candidateFloor: number;
}

export const DEFAULT_MATCH_SETTINGS: MatchSettings = {
  familyWeight: 0.55,
  nameWeight: 0.7,
  dobWeight: 0.3,
  nameOnlyFactor: 0.85,
  duplicateThreshold: 95,
  candidateFloor: 50,
};

/** Score 0–100 for a candidate against the searched person. */
export function matchScore(
  query: MatchInput,
  candidate: MatchInput,
  s: MatchSettings = DEFAULT_MATCH_SETTINGS,
): number {
  const family = jaroWinkler(query.familyName, candidate.familyName);
  const given = query.givenName ? jaroWinkler(query.givenName, candidate.givenName) : family;
  const dob = dobScore(query.birthDate, candidate.birthDate);
  const name = family * s.familyWeight + given * (1 - s.familyWeight);
  const score = dob === null ? name * s.nameOnlyFactor : name * s.nameWeight + dob * s.dobWeight;
  return Math.round(Math.min(1, Math.max(0, score)) * 100);
}

/** Kept for callers and tests that use the product default. */
export const DUPLICATE_THRESHOLD = DEFAULT_MATCH_SETTINGS.duplicateThreshold;

/** Normalises an identifier for comparison: case and separators do not matter. */
export const normaliseIdentifier = (value: string): string => value.replace(/[\s.-]/g, '').toUpperCase();
