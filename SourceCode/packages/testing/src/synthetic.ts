/**
 * Synthetic data generator (engineering-standard §7.3, §8 item 69). Output is deterministic per seed,
 * identifiable by the `SYN` prefix, and never derived from real records.
 */
export const SYNTHETIC_PREFIX = 'SYN';

/** Mulberry32: small, fast, deterministic PRNG; not for security use. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GIVEN = [
  'Avery',
  'Jordan',
  'Riley',
  'Casey',
  'Morgan',
  'Quinn',
  'Rowan',
  'Skyler',
  'Emerson',
  'Finley',
];
const FAMILY = ['Testcase', 'Example', 'Sample', 'Fixture', 'Placeholder', 'Synthetic'];

export interface SyntheticPerson {
  readonly personNumber: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate: string;
}

export class SyntheticData {
  private readonly next: () => number;
  private counter = 0;

  constructor(seed = 1) {
    this.next = seededRandom(seed);
  }

  pick<T>(items: readonly T[]): T {
    const item = items[Math.floor(this.next() * items.length)];
    if (item === undefined) throw new Error('pick() needs a non-empty list');
    return item;
  }

  id(kind: string): string {
    this.counter += 1;
    return `${SYNTHETIC_PREFIX}-${kind}-${String(this.counter).padStart(6, '0')}`;
  }

  /** A child or adult with a birth date `ageYears` before the reference date (YYYY-MM-DD). */
  person(referenceDate: string, ageYears: number): SyntheticPerson {
    const year = Number(referenceDate.slice(0, 4)) - ageYears;
    const month = 1 + Math.floor(this.next() * 12);
    const day = 1 + Math.floor(this.next() * 28);
    return {
      personNumber: this.id('P'),
      givenName: this.pick(GIVEN),
      familyName: this.pick(FAMILY),
      birthDate: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    };
  }
}
