import { person, personIdentifier, personName } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, gt, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  fullName,
  PERSON_RECORD_TYPE,
  personsOf,
  SEARCH_INDEXER_REGISTRY,
  type SearchChange,
  type SearchDocument,
  type SearchIndexer,
  type SearchIndexerRegistry,
  webLink,
} from '../../search/search.api.js';
import { PERSON_EVENTS } from '../person.api.js';

const MERGE_EVENTS = [PERSON_EVENTS.merged, PERSON_EVENTS.unmerged];

/**
 * The names other modules' entries carry (PersonDirectory.searchNames): live people only, never a
 * merged duplicate or a sealed birth identity (its name must not lead to the family's records).
 */
export async function searchNames(tx: Tx, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.db
    .select({ id: person.id, given: person.givenName, family: person.familyName })
    .from(person)
    .where(
      and(
        inArray(person.id, [...ids]),
        isNull(person.deletedAt),
        isNull(person.mergedIntoId),
        isNull(person.sealedAt),
      ),
    );
  return new Map(rows.map((r) => [r.id, fullName(r.given, r.family)]));
}

/**
 * Increment 164: the person entries of global search: names, other names (aliases, maiden names),
 * date of birth, the person number and the identifiers (matched exactly; the index keeps hashes).
 * A merged duplicate (increment 158) and a deleted person have no entry; a sealed birth identity
 * (increment 29) is marked sealed, so only holders of the sealed read find it.
 */
@Injectable()
export class PersonSearchIndexer implements SearchIndexer, OnModuleInit {
  readonly kind = 'person' as const;
  readonly recordTypes = [PERSON_RECORD_TYPE];
  readonly events = MERGE_EVENTS;

  constructor(@Inject(SEARCH_INDEXER_REGISTRY) private readonly registry: SearchIndexerRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  affected(_tx: Tx, change: SearchChange): Promise<string[]> {
    return Promise.resolve(personsOf(change, MERGE_EVENTS));
  }

  async ids(tx: Tx, after: string | null, limit: number): Promise<string[]> {
    const rows = await tx.db
      .select({ id: person.id })
      .from(person)
      .where(
        and(isNull(person.deletedAt), isNull(person.mergedIntoId), after ? gt(person.id, after) : undefined),
      )
      .orderBy(asc(person.id))
      .limit(limit);
    return rows.map((r) => r.id);
  }

  async build(tx: Tx, ids: readonly string[]): Promise<SearchDocument[]> {
    if (!ids.length) return [];
    const rows = await tx.db
      .select()
      .from(person)
      .where(and(inArray(person.id, [...ids]), isNull(person.deletedAt), isNull(person.mergedIntoId)));
    if (!rows.length) return [];
    const live = rows.map((r) => r.id);
    const names = await tx.db
      .select({ personId: personName.personId, given: personName.givenName, family: personName.familyName })
      .from(personName)
      .where(and(inArray(personName.personId, live), isNull(personName.deletedAt)));
    const identifiers = await tx.db
      .select({ personId: personIdentifier.personId, value: personIdentifier.value })
      .from(personIdentifier)
      .where(and(inArray(personIdentifier.personId, live), isNull(personIdentifier.deletedAt)));
    return rows.map((p): SearchDocument => {
      const name = fullName(p.givenName, p.middleName, p.familyName);
      const others = names.filter((n) => n.personId === p.id).map((n) => fullName(n.given, n.family));
      return {
        kind: 'person',
        id: p.id,
        title: name,
        summary: [
          // Increment 214 (Q8): the on-screen Person ID first; the text person number stays findable.
          `Person ID ${p.personNumberSeq}`,
          p.personNumber,
          p.birthDate ? `born ${p.birthDate}${p.birthDateEstimated ? ' (estimated)' : ''}` : '',
          others.length ? `also known as ${others.join(', ')}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        names: [name, fullName(p.givenName, p.familyName), ...others],
        identifiers: [
          String(p.personNumberSeq),
          p.personNumber,
          ...identifiers.filter((i) => i.personId === p.id).map((i) => i.value),
        ],
        birthDates: p.birthDate ? [p.birthDate] : [],
        text: [p.county, p.city].filter((v): v is string => Boolean(v)),
        status: null,
        link: webLink('person', p.id),
        acl: { orgUnitId: null, assigneeIds: [], restricted: false, sealed: p.sealedAt !== null },
      };
    });
  }
}
