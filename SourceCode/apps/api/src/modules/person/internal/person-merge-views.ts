import { NotFoundError } from '@ccwis/contracts';
import { person, personIdentifier, personMerge } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import type { MergeMove } from '../../../common/person-repoint.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import type { PersonMatch } from '../person.api.js';
import { identifierMatches } from './person-matching.js';
import { view } from './person-merge.service.js';
import { PersonService } from './person.service.js';

/** Rows moved and duplicates retired, per module and table. */
export function movesSummary(moves: readonly MergeMove[]) {
  const by = new Map<string, { module: string; table: string; moved: number; retired: number }>();
  for (const m of moves) {
    const key = `${m.module}|${m.table}`;
    const s = by.get(key) ?? { module: m.module, table: m.table, moved: 0, retired: 0 };
    if (m.op === 'repoint') s.moved += m.ids.length;
    else if (m.op === 'array') s.moved += m.rows.length;
    else if (m.op === 'retire') s.retired += m.rows.length;
    by.set(key, s);
  }
  return [...by.values()];
}

/** Increment 158: a person's merge history and duplicate candidates (person.matching rules). */
@Injectable()
export class PersonMergeViews {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly persons: PersonService,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  history(actor: ActorContext, personId: string) {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db
        .select()
        .from(personMerge)
        .where(
          and(
            isNull(personMerge.deletedAt),
            or(eq(personMerge.survivorId, personId), eq(personMerge.mergedId, personId)),
          ),
        )
        .orderBy(desc(personMerge.requestedAt));
      const people = rows.length
        ? await tx.db
            .select()
            .from(person)
            .where(inArray(person.id, [...new Set(rows.flatMap((r) => [r.survivorId, r.mergedId]))]))
        : [];
      const userIds = rows.flatMap((r) => [r.requestedBy, r.requestedTo, r.mergedBy, r.unmergedBy]);
      const names = await this.users.names(tx, [...new Set(userIds.filter((x): x is string => !!x))]);
      const who = (id: string | null) => (id ? (names[id] ?? 'Unknown user') : null);
      const label = (id: string) => {
        const p = people.find((x) => x.id === id);
        return p
          ? {
              id,
              personNumber: p.personNumber,
              personNumberSeq: p.personNumberSeq,
              name: `${p.givenName} ${p.familyName}`,
            }
          : { id };
      };
      return rows.map((r) => ({
        ...view(r),
        survivor: label(r.survivorId),
        merged: label(r.mergedId),
        requestedByName: who(r.requestedBy),
        requestedToName: who(r.requestedTo),
        mergedByName: who(r.mergedBy),
        unmergedByName: who(r.unmergedBy),
        moves: movesSummary(r.moves as MergeMove[]),
      }));
    });
  }

  /** Other people who may be the same person: name and birth date scores, and definite identifiers. */
  duplicates(actor: ActorContext, personId: string): Promise<PersonMatch[]> {
    return this.uow.run(actor, async (tx) => {
      const [p] = await tx.db
        .select()
        .from(person)
        .where(and(eq(person.id, personId), isNull(person.deletedAt), isNull(person.sealedAt)));
      if (!p) throw new NotFoundError('Person not found');
      if (p.mergedIntoId) return [];
      const ids = await tx.db
        .select({ type: personIdentifier.type, value: personIdentifier.value })
        .from(personIdentifier)
        .where(and(eq(personIdentifier.personId, personId), isNull(personIdentifier.deletedAt)))
        .limit(10);
      const found = new Map<string, PersonMatch>();
      for (const i of ids)
        for (const m of await identifierMatches(tx, this.defs, this.codes, {
          givenName: p.givenName,
          familyName: p.familyName,
          identifierType: i.type,
          identifierValue: i.value,
        }))
          if (!found.has(m.id)) found.set(m.id, m);
      for (const m of await this.persons.match(tx, {
        givenName: p.givenName,
        familyName: p.familyName,
        birthDate: p.birthDate ?? undefined,
      }))
        if (!found.has(m.id)) found.set(m.id, m);
      found.delete(personId);
      return [...found.values()].sort((a, b) => b.score - a.score).slice(0, 10);
    });
  }
}
