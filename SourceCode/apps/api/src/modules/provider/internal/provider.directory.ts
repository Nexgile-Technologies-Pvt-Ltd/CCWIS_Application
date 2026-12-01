import { NotFoundError } from '@ccwis/contracts';
import { providerMember, providerRef } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { ProviderDirectory, ProviderHousehold, ProviderSearch, ProviderView } from '../provider.api.js';
import { matchesSearch, type SearchAttributes } from './provider-search.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { kinTypes } from './kinship.js';
import { ProviderHouseholds } from './provider-household.js';

const columns = {
  id: providerRef.id,
  externalId: providerRef.externalId,
  name: providerRef.name,
  type: providerRef.type,
  licenceStatus: providerRef.licenceStatus,
  capacity: providerRef.capacity,
  county: providerRef.county,
  address: providerRef.address,
  // Increment 250 (B6).
  phone: providerRef.phone,
  organizationName: providerRef.organizationName,
  primaryWorker: providerRef.primaryWorker,
  programName: providerRef.programName,
  preferred: providerRef.preferred,
  category: providerRef.category,
  searchAttributes: providerRef.searchAttributes,
};

type Row = Pick<typeof providerRef.$inferSelect, keyof typeof columns>;

/** Increment 250: the view's sector, structures and office come from the search attributes. */
function toView(row: Row, kin: boolean): ProviderView {
  const { searchAttributes, ...rest } = row;
  const a = (searchAttributes ?? {}) as SearchAttributes;
  return {
    ...rest,
    kin,
    sector: a.sector ?? null,
    placementStructures: a.placementStructures ?? [],
    agencyOffice: a.agencyOffice?.trim() || null,
  };
}

@Injectable()
export class ProviderDirectoryService implements ProviderDirectory {
  constructor(
    private readonly householdReader: ProviderHouseholds,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  private async withKin(tx: Tx, rows: Row[]): Promise<ProviderView[]> {
    const kin = await kinTypes(
      this.defs,
      tx,
      rows.map((r) => r.type),
    );
    return rows.map((r) => toView(r, kin.has(r.type)));
  }

  async kinshipChildren(
    tx: Tx,
    providerIds: readonly string[],
  ): Promise<Map<string, readonly string[] | null>> {
    const out = new Map<string, readonly string[] | null>();
    if (providerIds.length === 0) return out;
    const rows = await tx.db
      .select({ id: providerRef.id, children: providerRef.kinshipChildPersonIds })
      .from(providerRef)
      .where(inArray(providerRef.id, [...new Set(providerIds)]));
    for (const r of rows) out.set(r.id, r.children ?? null);
    return out;
  }

  households(tx: Tx, providerIds: readonly string[]): Promise<ProviderHousehold[]> {
    return this.householdReader.households(tx, providerIds);
  }

  memberSsn(tx: Tx, providerId: string, position: number): Promise<string | null> {
    return this.householdReader.memberSsn(tx, providerId, position);
  }

  async get(tx: Tx, id: string): Promise<ProviderView> {
    const [row] = await tx.db
      .select(columns)
      .from(providerRef)
      .where(and(eq(providerRef.id, id), isNull(providerRef.deletedAt)));
    if (!row) throw new NotFoundError('Provider not found');
    return (await this.withKin(tx, [row]))[0]!;
  }

  async search(tx: Tx, criteria: ProviderSearch): Promise<ProviderView[]> {
    const rows = await tx.db
      .select(columns)
      .from(providerRef)
      .where(isNull(providerRef.deletedAt))
      .orderBy(asc(providerRef.name));
    const people = rows.length
      ? await tx.db
          .select({
            providerId: providerMember.providerRefId,
            givenName: providerMember.givenName,
            familyName: providerMember.familyName,
          })
          .from(providerMember)
          .where(
            and(
              inArray(
                providerMember.providerRefId,
                rows.map((r) => r.id),
              ),
              isNull(providerMember.toOn),
            ),
          )
      : [];
    const found = rows.filter((r) =>
      matchesSearch(
        {
          ...r,
          attributes: r.searchAttributes as SearchAttributes,
          people: people.filter((p) => p.providerId === r.id),
        },
        criteria,
      ),
    );
    return this.withKin(tx, found);
  }

  async list(tx: Tx): Promise<ProviderView[]> {
    return this.withKin(
      tx,
      await tx.db
        .select(columns)
        .from(providerRef)
        .where(isNull(providerRef.deletedAt))
        .orderBy(asc(providerRef.name)),
    );
  }
}
