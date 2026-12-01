import { ConcurrencyConflictError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { contactMethod, person, personAddress, personIdentifier, relationship } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
} from '../../workflow/workflow.api.js';
import type {
  HealthEvent,
  PersonDemographics,
  PersonWellbeing,
  PersonDirectory,
  PersonMatch,
  PersonSummary,
  RelationshipView,
  SenStatus,
  SuccessorName,
} from '../person.api.js';
import { identifierMatches, type MatchQuery, matchSettings, summary } from './person-matching.js';
import { nameMatches } from './person-name-candidates.js';
import { addHealthEvent, dangerToWorker, endHealthEvent, wellbeing } from './person-wellbeing.js';
import type { ProfileInput } from './profile-body.js';
import { applyProfile } from './profile-save.js';
import { caregiverWarnings } from './caregiver-warning.js';
import { latestPerPair } from './relationship-pairs.js';
import { senStatuses } from './person-sen.js';
import { searchNames } from './person-search-indexer.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';

export interface NewPerson {
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate?: string | undefined;
  readonly birthDateEstimated?: boolean | undefined;
  readonly sex?: string | undefined;
  readonly phone?: string | undefined;
  readonly addressLine?: string | undefined;
  readonly city?: string | undefined;
  readonly county?: string | undefined;
  /** Required when a close match exists (prototype: "creation is blocked above 95 unless a reason is recorded"). */
  readonly duplicateReason?: string | undefined;
  /** Increment 149: the whole CJAMS profile when the person is added at intake (mode `add`). */
  readonly profile?: Omit<ProfileInput, 'givenName' | 'familyName'> | undefined;
}

/** Master person index: search before create, reversible duplicates are explained, not hidden. */
/** Relationship types AFCARS reads as legal or biological parents and as siblings (increment 88). */
const PARENT_TYPES = [
  'parent',
  'biological-parent',
  'biological-mother',
  'biological-father',
  'adoptive-parent',
];
const CHILD_TYPES = ['child', 'biological-child', 'biological-daughter', 'biological-son', 'adoptive-child'];
const SIBLING_TYPES = ['sibling', 'half-sibling'];

@Injectable()
export class PersonService implements PersonDirectory {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  search(actor: ActorContext, q: MatchQuery): Promise<PersonMatch[]> {
    return this.uow.run(actor, (tx) => this.match(tx, q));
  }

  get(actor: ActorContext, id: string): Promise<PersonSummary> {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select()
        .from(person)
        .where(and(eq(person.id, id), isNull(person.deletedAt), isNull(person.sealedAt)));
      if (!row) throw new NotFoundError('Person not found');
      return summary(row);
    });
  }

  create(actor: ActorContext, input: NewPerson): Promise<PersonSummary> {
    return this.uow.run(actor, (tx) => this.createIn(tx, input));
  }

  register(
    tx: Tx,
    input: { givenName: string; familyName: string; birthDate: string | null; reason: string },
  ): Promise<PersonSummary> {
    return this.createIn(tx, {
      givenName: input.givenName,
      familyName: input.familyName,
      ...(input.birthDate ? { birthDate: input.birthDate } : {}),
      duplicateReason: input.reason,
    });
  }

  async createIn(tx: Tx, input: NewPerson): Promise<PersonSummary> {
    if (!input.profile)
      await assertCodes(tx, this.codes, [{ field: 'sex', table: 'sex', value: input.sex ?? null }]);
    // The intake "Add person involved" form sends the date of birth inside the profile: match on it
    // too, or a near duplicate would pass without the reason (found in the integrated live walk).
    const birthDate = input.birthDate ?? input.profile?.birthDate ?? undefined;
    const [best] = await this.match(tx, { ...input, birthDate });
    const { duplicateThreshold } = await matchSettings(tx, this.defs);
    if (best && best.score >= duplicateThreshold && !input.duplicateReason?.trim()) {
      throw new ConcurrencyConflictError(
        'This person may already exist. Use the existing record or record why a new one is needed.',
        [
          {
            field: 'duplicateReason',
            code: 'POSSIBLE_DUPLICATE',
            message: `${best.givenName} ${best.familyName} (${best.personNumber}) scores ${best.score}`,
          },
        ],
      );
    }
    const [inserted] = await tx.db
      .insert(person)
      .values({
        agencyId: tx.actor.agencyId,
        personNumber: await this.numbering.next(tx, 'person'),
        givenName: input.givenName.trim(),
        familyName: input.familyName.trim(),
        birthDate: input.birthDate ?? null,
        birthDateEstimated: input.birthDateEstimated ?? false,
        sex: input.sex ?? null,
        phone: input.phone ?? null,
        addressLine: input.addressLine ?? null,
        city: input.city ?? null,
        county: input.county ?? null,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning();
    if (!inserted) throw new Error('Insert returned nothing');
    const row = input.profile
      ? await applyProfile(
          tx,
          { codes: this.codes, defs: this.defs, calendar: this.calendar },
          inserted,
          {
            birthDate: input.birthDate,
            birthDateEstimated: input.birthDateEstimated,
            sex: input.sex,
            ...input.profile,
            givenName: input.givenName,
            familyName: input.familyName,
          },
          'add',
        )
      : inserted;
    // The profile keeps history: the first address and phone become section rows too (increment 10).
    const owned = {
      agencyId: tx.actor.agencyId,
      personId: row.id,
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    };
    if (input.addressLine?.trim() && input.city?.trim())
      await tx.db.insert(personAddress).values({
        ...owned,
        type: 'home',
        line1: input.addressLine.trim(),
        city: input.city.trim(),
        county: input.county ?? null,
      });
    if (input.phone?.trim())
      await tx.db
        .insert(contactMethod)
        .values({ ...owned, type: 'mobile', value: input.phone.trim(), preferred: true });
    await tx.audit({
      action: 'person.created',
      entityType: 'person',
      entityId: row.id,
      after: { personNumber: row.personNumber, duplicateReason: input.duplicateReason ?? null },
    });
    return summary(row);
  }

  async summaries(tx: Tx, ids: readonly string[]): Promise<PersonSummary[]> {
    if (ids.length === 0) return [];
    const rows = await tx.db
      .select()
      .from(person)
      .where(inArray(person.id, [...ids]));
    return rows.map(summary);
  }

  /** Increment 164 (person-search-indexer.ts). */
  readonly searchNames = searchNames;

  async succeed(tx: Tx, fromId: string, name: SuccessorName): Promise<string> {
    const [from] = await tx.db.select().from(person).where(eq(person.id, fromId));
    if (!from) throw new NotFoundError('Person not found');
    const [row] = await tx.db
      .insert(person)
      .values({
        agencyId: tx.actor.agencyId,
        personNumber: await this.numbering.next(tx, 'person'),
        givenName: name.givenName.trim(),
        familyName: name.familyName.trim(),
        birthDate: from.birthDate,
        birthDateEstimated: from.birthDateEstimated,
        sex: from.sex,
        primaryLanguage: from.primaryLanguage,
        interpreterNeeded: from.interpreterNeeded,
        races: from.races,
        ethnicity: from.ethnicity,
        tribalAffiliation: from.tribalAffiliation,
        // Increment 283 (ADP4-37): the rest of the demographics; still no identifiers (no SSN).
        middleName: from.middleName,
        secondaryLanguage: from.secondaryLanguage,
        usCitizen: from.usCitizen,
        citizenship: from.citizenship,
        secondaryCitizenship: from.secondaryCitizenship,
        nationality: from.nationality,
        religion: from.religion,
        ...(name.priorAdoptionOn ? { priorAdoption: 'yes', priorAdoptionOn: name.priorAdoptionOn } : {}),
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning();
    if (!row) throw new Error('Insert returned nothing');
    await tx.db
      .update(person)
      .set({ sealedAt: tx.now, version: from.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(person.id, fromId));
    // The audit names neither identity to the other's readers: only the record ids.
    await tx.audit({ action: 'person.sealed', entityType: 'person', entityId: fromId, after: {} });
    await tx.audit({
      action: 'person.created',
      entityType: 'person',
      entityId: row.id,
      after: { personNumber: row.personNumber, adoptive: true },
    });
    return row.id;
  }

  async siblingsOf(tx: Tx, ids: readonly string[]): Promise<{ personId: string; siblingId: string }[]> {
    if (ids.length === 0) return [];
    const rows = await tx.db
      .select({ a: relationship.personAId, b: relationship.personBId })
      .from(relationship)
      .where(
        and(
          isNull(relationship.deletedAt),
          inArray(relationship.type, SIBLING_TYPES),
          or(inArray(relationship.personAId, [...ids]), inArray(relationship.personBId, [...ids])),
        ),
      );
    const wanted = new Set(ids);
    return rows.flatMap((r) => [
      ...(wanted.has(r.a) ? [{ personId: r.a, siblingId: r.b }] : []),
      ...(wanted.has(r.b) ? [{ personId: r.b, siblingId: r.a }] : []),
    ]);
  }

  async parentsOf(tx: Tx, childIds: readonly string[]): Promise<{ childId: string; parentId: string }[]> {
    if (childIds.length === 0) return [];
    // "A is parent of B", or the inverse "B is child of A" (increment 88 records either direction).
    const rows = await tx.db
      .select({ a: relationship.personAId, b: relationship.personBId, type: relationship.type })
      .from(relationship)
      .where(
        and(
          or(inArray(relationship.personBId, [...childIds]), inArray(relationship.personAId, [...childIds])),
          inArray(relationship.type, [...PARENT_TYPES, ...CHILD_TYPES]),
          isNull(relationship.deletedAt),
        ),
      );
    const wanted = new Set(childIds);
    return rows.flatMap((r) =>
      PARENT_TYPES.includes(r.type) && wanted.has(r.b)
        ? [{ childId: r.b, parentId: r.a }]
        : CHILD_TYPES.includes(r.type) && wanted.has(r.a)
          ? [{ childId: r.a, parentId: r.b }]
          : [],
    );
  }

  wellbeing(tx: Tx, ids: readonly string[]): Promise<PersonWellbeing[]> {
    return wellbeing(tx, ids);
  }

  async senStatus(tx: Tx, ids: readonly string[]): Promise<Map<string, SenStatus>> {
    return senStatuses(tx, this.defs, await this.calendar.today(tx), ids);
  }

  dangerToWorker(tx: Tx, ids: readonly string[]): Promise<string[]> {
    return dangerToWorker(tx, ids);
  }

  caregiverWarnings(tx: Tx, caregiverIds: readonly string[]): Promise<string[]> {
    return caregiverWarnings(tx, this.defs, caregiverIds);
  }

  async demographics(tx: Tx, ids: readonly string[]): Promise<PersonDemographics[]> {
    if (ids.length === 0) return [];
    return tx.db
      .select({
        id: person.id,
        birthDate: person.birthDate,
        birthDateEstimated: person.birthDateEstimated,
        sex: person.sex,
        races: person.races,
        ethnicity: person.ethnicity,
        tribalAffiliation: person.tribalAffiliation,
        deathDate: person.deathDate,
        citizenship: person.citizenship,
      })
      .from(person)
      .where(inArray(person.id, [...ids]));
  }

  async relationshipsAmong(tx: Tx, ids: readonly string[]): Promise<RelationshipView[]> {
    if (ids.length === 0) return [];
    // CW-ASMT-003: one relationship per pair (the latest), as setRelationship keeps it.
    const rows = await tx.db
      .select({
        id: relationship.id,
        personAId: relationship.personAId,
        personBId: relationship.personBId,
        type: relationship.type,
        isCaregiver: relationship.isCaregiver,
        createdAt: relationship.createdAt,
      })
      .from(relationship)
      .where(
        and(
          isNull(relationship.deletedAt),
          inArray(relationship.personAId, [...ids]),
          inArray(relationship.personBId, [...ids]),
        ),
      );
    return latestPerPair(rows).map(({ createdAt: _, ...r }) => r);
  }

  async setRelationship(
    tx: Tx,
    personAId: string,
    personBId: string,
    type: string,
    isCaregiver: boolean,
  ): Promise<RelationshipView> {
    const pair = or(
      and(eq(relationship.personAId, personAId), eq(relationship.personBId, personBId)),
      and(eq(relationship.personAId, personBId), eq(relationship.personBId, personAId)),
    );
    const earlier = await tx.db
      .update(relationship)
      .set({ deletedAt: tx.now, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(isNull(relationship.deletedAt), pair))
      .returning({ id: relationship.id, type: relationship.type });
    if (earlier.length)
      await tx.audit({
        action: 'relationship.replaced',
        entityType: 'person',
        entityId: personAId,
        before: earlier,
      });
    return this.addRelationship(tx, personAId, personBId, type, isCaregiver);
  }

  async addRelationship(
    tx: Tx,
    personAId: string,
    personBId: string,
    type: string,
    isCaregiver = false,
  ): Promise<RelationshipView> {
    if (personAId === personBId) throw new ValidationError('A person cannot be related to themselves');
    const [row] = await tx.db
      .insert(relationship)
      .values({
        agencyId: tx.actor.agencyId,
        personAId,
        personBId,
        type,
        isCaregiver,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning({
        id: relationship.id,
        personAId: relationship.personAId,
        personBId: relationship.personBId,
        type: relationship.type,
        isCaregiver: relationship.isCaregiver,
      });
    if (!row) throw new Error('Insert returned nothing');
    await tx.audit({ action: 'relationship.added', entityType: 'person', entityId: personAId, after: row });
    return row;
  }

  async identifierTypes(tx: Tx, personIds: readonly string[]): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    if (personIds.length === 0) return out;
    const rows = await tx.db
      .select({ personId: personIdentifier.personId, type: personIdentifier.type })
      .from(personIdentifier)
      .where(and(inArray(personIdentifier.personId, [...personIds]), isNull(personIdentifier.deletedAt)));
    for (const r of rows) out.set(r.personId, [...(out.get(r.personId) ?? []), r.type]);
    return out;
  }

  addHealthEvent(tx: Tx, personId: string, event: HealthEvent): Promise<string> {
    return addHealthEvent(tx, personId, event);
  }

  endHealthEvent(tx: Tx, personId: string, recordId: string, toOn: string): Promise<void> {
    return endHealthEvent(tx, personId, recordId, toOn);
  }

  /** Increment 158: also the duplicate candidates of a person (GET /persons/:id/duplicates). */
  async match(tx: Tx, q: MatchQuery): Promise<PersonMatch[]> {
    const exact = await identifierMatches(tx, this.defs, this.codes, q);
    // Increment 182: candidates in fixed tiers, so an exact name is never left out.
    const byName = await nameMatches(tx, q, await matchSettings(tx, this.defs));
    const seen = new Set(exact.map((m) => m.id));
    return [...exact, ...byName.filter((m) => !seen.has(m.id))].slice(0, 10);
  }
}
