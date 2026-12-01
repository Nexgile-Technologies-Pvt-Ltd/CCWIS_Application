import { MERGED_READ_ONLY, mergedInto } from './merged-person.js';
import { assertVersion } from '../../../common/zod-body.js';
import { RECORD_VIEWS, type RecordViews } from '../../audit/audit.api.js';
import { priorPermanency } from './profile-permanency.js';
import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { person, personIdentifier } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import {
  assertSectionAccess,
  maskIdentifier,
  SECTION_KEYS,
  type SectionKey,
  SECTIONS,
  SEALED_READ,
  SENSITIVE_READ,
} from './profile-sections.js';
import { relationships } from './relationships.js';
import { extendedCare, profileExtras, senView } from './person-details.js';
import { afterAddressChange, assertSectionRules, makeCurrent, onePrimary } from './profile-addresses.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { prepareSection } from './profile-prepare.js';
import { raiseHealthFollowUps } from './health-details.js';
import { DOCUMENT_DIRECTORY, type DocumentDirectory } from '../../documents/documents.api.js';

type PersonRow = typeof person.$inferSelect;
type SectionRow = Record<string, unknown> & {
  id: string;
  version: number;
  personId: string;
  fromOn: string | null;
  toOn: string | null;
  deletedAt: Date | null;
};

export interface DemographicsInput {
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate?: string | null | undefined;
  readonly birthDateEstimated?: boolean | undefined;
  readonly sex?: string | null | undefined;
  readonly primaryLanguage?: string | null | undefined;
  readonly interpreterNeeded?: boolean | undefined;
  readonly races?: readonly string[] | undefined;
  readonly ethnicity?: string | null | undefined;
  readonly tribalAffiliation?: string | null | undefined;
  /** AFCARS 1355.44(b)(15)–(b)(16) (increment 36); left unchanged when not sent. */
  readonly priorAdoption?: string | null | undefined;
  readonly priorAdoptionOn?: string | null | undefined;
  readonly priorAdoptionIntercountry?: boolean | null | undefined;
  readonly priorGuardianship?: string | null | undefined;
  readonly priorGuardianshipOn?: string | null | undefined;
  readonly deathDate?: string | null | undefined;
}

const CONFIDENTIAL_ADDRESS_TABLE = 'person.confidential-address';
const ADDRESS_FIELDS = ['line1', 'line2', 'city', 'county', 'state', 'postalCode'] as const;

/**
 * The person profile (data model §2.3; increment 10): demographics and the history sections.
 * Health and income need `person.sensitive.read`, and each view of them is audited; identifiers are
 * masked until revealed (audited); confidential addresses are hidden from staff without the permission.
 */
@Injectable()
export class ProfileService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) readonly calendar: TenantCalendar,
    @Inject(RECORD_VIEWS) private readonly recordViews: RecordViews,
    @Inject(USER_DIRECTORY) readonly users: UserDirectory,
    @Inject(DOCUMENT_DIRECTORY) readonly documents: DocumentDirectory,
  ) {}

  /** Address fields hidden when an address is confidential (`person.confidential-address`, Q10-3). */
  private async hiddenAddressFields(tx: Tx): Promise<Set<string>> {
    const hidden = new Set<string>();
    for (const field of ADDRESS_FIELDS) {
      const out = (await this.defs.decide(tx, CONFIDENTIAL_ADDRESS_TABLE, { field })).outputs[0];
      if (out?.['hidden'] === true) hidden.add(field);
    }
    return hidden;
  }

  profile(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      // A sealed birth identity is not discoverable without the permission (Q29-2).
      if (row.sealedAt && !caps.includes(SEALED_READ)) throw new NotFoundError('Person not found');
      await this.recordViews.viewed(tx, 'person.person', id); // increment 136: record views
      const sensitive = caps.includes(SENSITIVE_READ);
      const hidden = sensitive ? new Set<string>() : await this.hiddenAddressFields(tx);
      const sections: Record<string, unknown> = {};
      for (const key of SECTION_KEYS) {
        const def = SECTIONS[key];
        if (def.sensitive && !sensitive) {
          sections[key] = { restricted: true, items: [] };
          continue;
        }
        const items = (await this.rows(tx, key, id)).map((r) => this.shown(key, r, sensitive, hidden));
        sections[key] = { restricted: false, items };
      }
      if (sensitive)
        await tx.audit({
          action: 'person.sensitive-viewed',
          entityType: 'person',
          entityId: id,
          after: { sections: SECTION_KEYS.filter((k) => SECTIONS[k].sensitive) },
        });
      return {
        id: row.id,
        version: row.version,
        personNumber: row.personNumber,
        givenName: row.givenName,
        familyName: row.familyName,
        birthDate: row.birthDate,
        birthDateEstimated: row.birthDateEstimated,
        sex: row.sex,
        primaryLanguage: row.primaryLanguage,
        interpreterNeeded: row.interpreterNeeded,
        races: row.races,
        ethnicity: row.ethnicity,
        tribalAffiliation: row.tribalAffiliation,
        priorAdoption: row.priorAdoption,
        priorAdoptionOn: row.priorAdoptionOn,
        priorAdoptionIntercountry: row.priorAdoptionIntercountry,
        priorGuardianship: row.priorGuardianship,
        priorGuardianshipOn: row.priorGuardianshipOn,
        deathDate: row.deathDate,
        ...profileExtras(row, caps), // increment 214: with the photo when the viewer may see it
        ...(await senView(tx, this.defs, this.calendar, row)), // increment 173 (CJAMS SEN status)
        createdAt: row.createdAt.toISOString(),
        canSeeSensitive: sensitive,
        sections,
        sealed: row.sealedAt !== null,
        // Increment 158: a merged duplicate points to its survivor (the page shows a banner).
        mergedIntoId: row.mergedIntoId,
        mergedAt: row.mergedAt?.toISOString() ?? null,
        mergedInto: await mergedInto(tx, row.mergedIntoId),
        relationships: await relationships(tx, this.defs, id, caps),
        // Increment 97 (CJAMS 18-21): it draws on health and employment, so only with the permission.
        extendedCare: sensitive
          ? await extendedCare(tx, this.defs, id, row.birthDate, await this.calendar.today(tx))
          : null,
      };
    });
  }

  updateDemographics(actor: ActorContext, id: string, expectedVersion: number, input: DemographicsInput) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id, true);
      if (row.version !== expectedVersion)
        throw new ConcurrencyConflictError('Someone else changed this person. Reload and try again.');
      await assertCodes(tx, this.codes, [
        { field: 'primaryLanguage', table: 'language', value: input.primaryLanguage ?? null },
        { field: 'sex', table: 'sex', value: input.sex ?? null },
        { field: 'races', table: 'race', value: input.races ? [...input.races] : null },
        { field: 'ethnicity', table: 'ethnicity', value: input.ethnicity ?? null },
        { field: 'priorAdoption', table: 'prior-permanency', value: input.priorAdoption ?? null },
        { field: 'priorGuardianship', table: 'prior-permanency', value: input.priorGuardianship ?? null },
      ]);
      if (input.deathDate && input.birthDate && input.deathDate < input.birthDate)
        throw new ValidationError('The date of death cannot be before the date of birth.', [
          { field: 'deathDate', code: 'BEFORE_BIRTH', message: 'Before the date of birth' },
        ]);
      const changes = {
        givenName: input.givenName.trim(),
        familyName: input.familyName.trim(),
        birthDate: input.birthDate ?? null,
        birthDateEstimated: input.birthDateEstimated ?? false,
        sex: input.sex ?? null,
        primaryLanguage: input.primaryLanguage ?? null,
        interpreterNeeded: input.interpreterNeeded ?? false,
        races: [...new Set(input.races ?? [])],
        ethnicity: input.ethnicity ?? null,
        tribalAffiliation: input.tribalAffiliation?.trim() || null,
        deathDate: input.deathDate ?? null,
        ...priorPermanency(input, row),
      };
      const [updated] = await tx.db
        .update(person)
        .set({ ...changes, version: row.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(person.id, id), eq(person.version, row.version)))
        .returning();
      if (!updated)
        throw new ConcurrencyConflictError('Someone else changed this person. Reload and try again.');
      const before = Object.fromEntries(Object.keys(changes).map((k) => [k, row[k as keyof PersonRow]]));
      await tx.audit({
        action: 'person.demographics-updated',
        entityType: 'person',
        entityId: id,
        before,
        after: changes,
      });
      return { id, version: updated.version };
    });
  }

  addItem(
    actor: ActorContext,
    id: string,
    key: SectionKey,
    body: Record<string, unknown>,
    caps: readonly string[],
  ) {
    assertSectionAccess(key, caps);
    return this.uow.run(actor, async (tx) => {
      await this.load(tx, id, true);
      await this.validate(tx, key, body);
      const values = await prepareSection(tx, this, key, body, undefined, id);
      const table = SECTIONS[key].table as unknown as PgTable;
      const [created] = (await tx.db
        .insert(table)
        .values({
          ...values,
          agencyId: actor.agencyId,
          personId: id,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        } as never)
        .returning()) as SectionRow[];
      if (!created) throw new Error('Insert returned nothing');
      await this.afterChange(tx, key, created);
      await tx.audit({
        action: `person.${key}-added`,
        entityType: 'person',
        entityId: id,
        after: { itemId: created.id, ...(SECTIONS[key].sensitive ? {} : this.safe(key, body)) },
      });
      return { id: created.id };
    });
  }

  updateItem(
    actor: ActorContext,
    id: string,
    key: SectionKey,
    itemId: string,
    body: Record<string, unknown>,
    caps: readonly string[],
    expectedVersion: number,
  ) {
    assertSectionAccess(key, caps);
    return this.uow.run(actor, async (tx) => {
      await this.load(tx, id, true);
      const current = await this.item(tx, key, id, itemId);
      assertVersion(current.version, expectedVersion); // increment 142 (F4 phase 2)
      await this.validate(tx, key, body, current);
      const values = await prepareSection(tx, this, key, body, current, id);
      const table = SECTIONS[key].table as unknown as PgTable & { id: never; version: never };
      const [updated] = (await tx.db
        .update(table)
        .set({ ...values, version: current.version + 1, updatedBy: actor.userId, updatedAt: tx.now } as never)
        .where(and(eq(table.id, itemId), eq(table.version, current.version as never)))
        .returning()) as SectionRow[];
      if (!updated)
        throw new ConcurrencyConflictError('Someone else changed this record. Reload and try again.');
      await this.afterChange(tx, key, updated, current);
      await tx.audit({
        action: `person.${key}-updated`,
        entityType: 'person',
        entityId: id,
        after: { itemId, ...(SECTIONS[key].sensitive ? {} : this.safe(key, body)) },
      });
      return { id: itemId };
    });
  }

  /** "Entered in error": a soft delete with the reason; history that was true is ended, not removed. */
  removeItem(
    actor: ActorContext,
    id: string,
    key: SectionKey,
    itemId: string,
    reason: string,
    caps: readonly string[],
  ) {
    assertSectionAccess(key, caps);
    return this.uow.run(actor, async (tx) => {
      await this.load(tx, id, true);
      const current = await this.item(tx, key, id, itemId);
      const table = SECTIONS[key].table as unknown as PgTable & { id: never };
      await tx.db
        .update(table)
        .set({
          deletedAt: tx.now,
          version: current.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        } as never)
        .where(eq(table.id, itemId));
      await tx.audit({
        action: `person.${key}-removed`,
        entityType: 'person',
        entityId: id,
        after: { itemId, reason },
      });
      return { id: itemId };
    });
  }

  /** Shows one identifier in full, for staff with the sensitive permission; audited. */
  reveal(actor: ActorContext, id: string, itemId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      if (!caps.includes(SENSITIVE_READ)) throw new ForbiddenError('You cannot see this identifier in full.');
      const row = await this.item(tx, 'identifiers', id, itemId);
      await tx.audit({
        action: 'person.identifier-revealed',
        entityType: 'person',
        entityId: id,
        after: { itemId, type: row['type'] },
      });
      return { value: String(row['value']) };
    });
  }

  private async validate(
    tx: Tx,
    key: SectionKey,
    body: Record<string, unknown>,
    current?: SectionRow,
  ): Promise<void> {
    assertSectionRules(key, body);
    const fromOn = body['fromOn'] as string | null | undefined;
    const toOn = body['toOn'] as string | null | undefined;
    if (fromOn && toOn && toOn < fromOn)
      throw new ValidationError('The end date cannot be before the start date.', [
        { field: 'toOn', code: 'BEFORE_START', message: 'Before the start date' },
      ]);
    await assertCodes(
      tx,
      this.codes,
      Object.entries(SECTIONS[key].codes).map(([field, table]) => ({
        field,
        table,
        // An unchanged value is kept even when the list no longer offers it (increment 149).
        value:
          current && current[field] === body[field] ? null : ((body[field] as string | undefined) ?? null),
      })),
    );
  }

  /** Increment 149: addresses (current address) and contact methods (one primary per grid). */
  private async afterChange(tx: Tx, key: SectionKey, row: SectionRow, before?: SectionRow): Promise<void> {
    if (key === 'addresses') await afterAddressChange(tx, row, () => this.hiddenAddressFields(tx));
    if (key === 'contacts') await onePrimary(tx, row);
    // Increment 205 (A-19): a behavioural health entry reminds the worker to complete the CANS.
    if (key === 'health' && before?.['type'] !== row['type']) await raiseHealthFollowUps(tx, this.defs, row);
  }

  /** CJAMS "Current Address" radio (video 3 f0076): the chosen address becomes the current one. */
  setCurrentAddress(actor: ActorContext, id: string, itemId: string) {
    return this.uow.run(actor, async (tx) => {
      await this.load(tx, id, true);
      const row = await this.item(tx, 'addresses', id, itemId);
      await makeCurrent(tx, row, () => this.hiddenAddressFields(tx));
      await tx.audit({
        action: 'person.address-current',
        entityType: 'person',
        entityId: id,
        after: { itemId },
      });
      return { id: itemId };
    });
  }

  private shown(key: SectionKey, r: SectionRow, sensitive: boolean, hidden: ReadonlySet<string>) {
    const base = Object.fromEntries(
      Object.entries(r).filter(
        ([k]) => !['agencyId', 'personId', 'createdBy', 'updatedBy', 'deletedAt', 'createdAt'].includes(k),
      ),
    );
    base['updatedAt'] = (r['updatedAt'] as Date).toISOString();
    if (key === 'identifiers') base['value'] = maskIdentifier(String(r['value']));
    if (key === 'addresses' && r['confidential'] === true && !sensitive)
      for (const field of hidden) base[field] = field === 'line1' ? 'Confidential address' : null;
    return base;
  }

  private safe(key: SectionKey, body: Record<string, unknown>) {
    return key === 'identifiers' ? { ...body, value: maskIdentifier(String(body['value'])) } : body;
  }

  private rows(tx: Tx, key: SectionKey, personId: string): Promise<SectionRow[]> {
    const t = SECTIONS[key].table as unknown as typeof personIdentifier;
    return tx.db
      .select()
      .from(t)
      .where(and(eq(t.personId, personId), isNull(t.deletedAt)))
      .orderBy(sql`${t.toOn} IS NOT NULL`, desc(t.fromOn), desc(t.createdAt)) as unknown as Promise<
      SectionRow[]
    >;
  }

  private async item(tx: Tx, key: SectionKey, personId: string, itemId: string): Promise<SectionRow> {
    const t = SECTIONS[key].table as unknown as typeof personIdentifier;
    const [row] = (await tx.db
      .select()
      .from(t)
      .where(
        and(eq(t.id, itemId), eq(t.personId, personId), isNull(t.deletedAt)),
      )) as unknown as SectionRow[];
    if (!row) throw new NotFoundError(`${SECTIONS[key].label} not found`);
    return row;
  }

  private async load(tx: Tx, id: string, forWrite = false): Promise<PersonRow> {
    const [row] = await tx.db
      .select()
      .from(person)
      .where(and(eq(person.id, id), isNull(person.deletedAt)));
    if (!row) throw new NotFoundError('Person not found');
    if (row.mergedIntoId && forWrite) throw new InvalidTransitionError(MERGED_READ_ONLY);
    if (row.sealedAt && forWrite)
      throw new InvalidTransitionError('This record is sealed and cannot be changed.');
    return row;
  }
}
