import type { Tx } from '../../../infrastructure/unit-of-work.js';

/**
 * Increment 233 (out-of-home requirements): the facts the out-of-home checklists are ticked from.
 * Each source is a small provider that registers itself with `OOH_FACT_SOURCES` when its module
 * starts (as WORKLOAD_SOURCES), so a later increment adds a source in its own file and module (the
 * case plan, the youth transition plan, the health exams) without touching a shared file. Until a
 * source reports a fact key, the items that need it are "not tracked yet".
 */

/** What a timeline entry shows (the out-of-home timeline of the right rail). */
export type OohTimelineKind =
  'removal' | 'placement' | 'living-arrangement' | 'custody' | 'petition' | 'hearing' | 'order';

/** One dated fact about a child (or the whole case) from a recorded record. */
export interface OohFact {
  /** The fact key, `<source>.<what>[.<kind>]`, e.g. `court.hearing-held.adjudicatory`. */
  readonly fact: string;
  /** The child it is about; null for the whole case (it counts for every child). */
  readonly childPersonId: string | null;
  /** The day it happened, `YYYY-MM-DD` in the agency's time zone; null when the record has no date. */
  readonly on: string | null;
  /** The last day of a period (placement, custody), or null while it is open. */
  readonly until?: string | null;
  /** What the widget shows as evidence, e.g. "Petition filed" or the provider's name. */
  readonly label: string;
  readonly recordId?: string | null;
  /** Shown on the out-of-home timeline as this kind. */
  readonly timeline?: OohTimelineKind;
  /** A status the timeline entry shows (a hearing: held, scheduled). */
  readonly status?: string | null;
  /** A second line (a placement's setting, a custodian's name). */
  readonly detail?: string | null;
}

/** What a source is asked for: one service case and the children in out-of-home care on it. */
export interface OohFactScope {
  readonly caseId: string;
  readonly childPersonIds: readonly string[];
  /** The agency's IANA time zone, to turn instants into days. */
  readonly timeZone: string;
  /** Today in the agency's time zone (`YYYY-MM-DD`). */
  readonly today: string;
}

export interface OohFactSource {
  /** A stable name, e.g. `court`. */
  readonly key: string;
  /**
   * The read permission a viewer needs to see this source's facts (for example `court.record.read`).
   * Without it, the items that need these facts show as "no access", never done or overdue.
   */
  readonly readPermission?: string;
  /** Whether this source reports the fact key (or its sub-keys). */
  provides(fact: string): boolean;
  collect(tx: Tx, scope: OohFactScope): Promise<readonly OohFact[]>;
}

export interface OohFactRegistry {
  register(source: OohFactSource): void;
}
export const OOH_FACT_SOURCES = Symbol('OOH_FACT_SOURCES');

/** True when `fact` is `key` or one of its sub-keys (`court.hearing-held` → `court.hearing-held.x`). */
export function factMatches(key: string, fact: string): boolean {
  return fact === key || fact.startsWith(`${key}.`);
}

/** A source that reports a fixed set of fact keys and their sub-keys. */
export function providesAny(keys: readonly string[]): (fact: string) => boolean {
  return (fact) => keys.some((k) => factMatches(k, fact));
}

/** An instant as a day in the agency's time zone (`YYYY-MM-DD`). */
export function dayIn(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
}
