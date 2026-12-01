import { person } from '@ccwis/db';
import { and, asc, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { PersonMatch } from '../person.api.js';
import { type MatchSettings, matchScore } from './matching.js';
import { type MatchQuery, summary } from './person-matching.js';

type PersonRow = typeof person.$inferSelect;

/** Rows taken per tier; the tiers together score at most about 1,400 people. */
const TIER_LIMIT = { family: 500, given: 200, prefix: 300, initial: 400 } as const;

const family = sql`lower(${person.familyName})`;
const given = sql`lower(${person.givenName})`;

/** A LIKE pattern for a prefix; the user's own % and _ are literal. */
const prefixOf = (value: string): string => `${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Increment 182 (video 1.7 reopened): the people a name search scores. Before, any 500 people whose
 * family or given name started with the same letter were scored, in no order, so with thousands of
 * people an exact name could be left out. The candidates now come in tiers, each in a fixed order,
 * using the lower-case name indexes (migration 0174):
 * 1. the same family name, the same given name first;
 * 2. the same given name with a family name of the same initial (a family-name typo);
 * 3. family names starting with the same three letters (Smyth for Smith);
 * 4. the old wide net: either name starting with the same letter, in name order.
 * An exact given and family name is always a candidate (tier 1 unless 500 people share the family
 * name and the given name sorts after them, which the "same given name first" order prevents).
 */
async function candidates(tx: Tx, q: MatchQuery): Promise<PersonRow[]> {
  const f = q.familyName.trim().toLowerCase();
  const g = q.givenName.trim().toLowerCase();
  const live = and(
    isNull(person.deletedAt),
    // A sealed birth identity is never offered as a match (increment 29).
    isNull(person.sealedAt),
    // Increment 158: a merged duplicate is never offered; its survivor is.
    isNull(person.mergedIntoId),
  );
  const byName = [asc(family), asc(given), asc(person.id)];
  const tier = (where: SQL | undefined, limit: number, order: SQL[] = byName) =>
    tx.db
      .select()
      .from(person)
      .where(and(live, where))
      .orderBy(...order)
      .limit(limit);
  const initial = prefixOf(f.slice(0, 1));
  // One query at a time: the transaction has one connection.
  const tiers: PersonRow[][] = [
    await tier(sql`${family} = ${f}`, TIER_LIMIT.family, [
      sql`(${given} = ${g}) desc`,
      asc(given),
      asc(person.id),
    ]),
  ];
  if (g) tiers.push(await tier(and(sql`${given} = ${g}`, sql`${family} like ${initial}`), TIER_LIMIT.given));
  if (f.length >= 3)
    tiers.push(await tier(sql`${family} like ${prefixOf(f.slice(0, 3))}`, TIER_LIMIT.prefix));
  tiers.push(
    await tier(
      or(sql`${family} like ${initial}`, g ? sql`${given} like ${prefixOf(g.slice(0, 1))}` : undefined),
      TIER_LIMIT.initial,
    ),
  );
  const seen = new Set<string>();
  return tiers.flat().filter((r) => !seen.has(r.id) && Boolean(seen.add(r.id)));
}

/** The ten best name matches at or above the candidate floor, best first (a tie keeps the tier order). */
export async function nameMatches(tx: Tx, q: MatchQuery, s: MatchSettings): Promise<PersonMatch[]> {
  if (!q.familyName.trim()) return [];
  const rows = await candidates(tx, q);
  return rows
    .map((c) => ({ ...summary(c), score: matchScore(q, c, s) }))
    .filter((m) => m.score >= s.candidateFloor)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
}
