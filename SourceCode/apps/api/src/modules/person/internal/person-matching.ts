import { person, personIdentifier } from '@ccwis/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import type { PersonMatch } from '../person.api.js';
import { DEFAULT_MATCH_SETTINGS, type MatchSettings, normaliseIdentifier } from './matching.js';
import type { PersonSummary } from '../person.api.js';

/** The summary a search returns for a person row. */
export const summary = (r: typeof person.$inferSelect): PersonSummary => ({
  id: r.id,
  personNumber: r.personNumber,
  personNumberSeq: r.personNumberSeq,
  givenName: r.givenName,
  familyName: r.familyName,
  birthDate: r.birthDate,
  birthDateEstimated: r.birthDateEstimated,
  sex: r.sex,
  county: r.county,
  mergedIntoId: r.mergedIntoId,
});

/** A person search: name and date of birth, and optionally an identifier (increment 128). */
export interface MatchQuery {
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate?: string | undefined;
  readonly identifierType?: string | undefined;
  readonly identifierValue?: string | undefined;
}

/** Increment 128: the matching weights and thresholds (person.matching), defaults when unset. */
export async function matchSettings(tx: Tx, defs: DefinitionReader): Promise<MatchSettings> {
  const get = async (setting: string, fallback: number) => {
    const r = await defs.decide(tx, 'person.matching', { setting }).catch(() => null);
    const v = r?.outputs[0]?.['value'];
    return typeof v === 'number' ? v : fallback;
  };
  const d = DEFAULT_MATCH_SETTINGS;
  return {
    familyWeight: await get('family-weight', d.familyWeight),
    nameWeight: await get('name-weight', d.nameWeight),
    dobWeight: await get('dob-weight', d.dobWeight),
    nameOnlyFactor: await get('name-only-factor', d.nameOnlyFactor),
    duplicateThreshold: await get('duplicate-threshold', d.duplicateThreshold),
    candidateFloor: await get('candidate-floor', d.candidateFloor),
  };
}

/**
 * Increment 128: people holding the searched identifier, when its type is a definite match
 * (person.match-identifiers), e.g. a state client number. They score 100 whatever the name.
 */
export async function identifierMatches(
  tx: Tx,
  defs: DefinitionReader,
  codes: CodeTableReader,
  q: MatchQuery,
): Promise<PersonMatch[]> {
  if (!q.identifierType || !q.identifierValue?.trim()) return [];
  await assertCodes(tx, codes, [
    { field: 'identifierType', table: 'identifier-type', value: q.identifierType },
  ]);
  const rule = await defs
    .decide(tx, 'person.match-identifiers', { type: q.identifierType })
    .catch(() => null);
  if (rule?.outputs[0]?.['exactMatch'] !== true) return [];
  const holders = await tx.db
    .select({ personId: personIdentifier.personId })
    .from(personIdentifier)
    .where(
      and(
        eq(personIdentifier.type, q.identifierType),
        isNull(personIdentifier.deletedAt),
        sql`upper(regexp_replace(${personIdentifier.value}, '[[:space:].-]', '', 'g')) = ${normaliseIdentifier(q.identifierValue)}`,
      ),
    );
  if (!holders.length) return [];
  const rows = await tx.db
    .select()
    .from(person)
    .where(
      and(
        inArray(
          person.id,
          holders.map((h) => h.personId),
        ),
        isNull(person.deletedAt),
        isNull(person.sealedAt),
        // Increment 158: a merged duplicate is never offered; its survivor is.
        isNull(person.mergedIntoId),
      ),
    );
  return rows.map((r) => ({ ...summary(r), score: 100, matchedOn: q.identifierType }));
}
