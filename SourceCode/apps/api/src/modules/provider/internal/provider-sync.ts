import { ConcurrencyConflictError } from '@ccwis/contracts';
import { providerRef } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import type { SearchAttributes } from './provider-search.js';

export interface ProviderSyncInput {
  readonly name: string;
  /** Code value (provider-type); a kinship home is the provider product's kin attribute (Q56-1). */
  readonly type: string;
  /** Code value (licence-status), from the licensing system of record (D-7). */
  readonly licenceStatus: string;
  readonly capacity: number;
  readonly county: string | null;
  /** Increment 183: the address as one line; left out = unchanged. */
  readonly address?: string | null | undefined;
  /** Increment 189 (OOH-28): the CJAMS search attributes; left out = unchanged. */
  readonly searchAttributes?: SearchAttributes | undefined;
  /**
   * Increment 250 (spec part B, B6): the PLACEMENT DETAILS and result columns. Each left out =
   * unchanged; null clears it.
   */
  readonly phone?: string | null | undefined;
  readonly organizationName?: string | null | undefined;
  readonly primaryWorker?: string | null | undefined;
  readonly programName?: string | null | undefined;
  readonly preferred?: boolean | undefined;
  /** Code value (placement-provider-category). */
  readonly category?: string | null | undefined;
  /** The children (person ids) approved for a kinship home; null = not sent (not checked). */
  readonly kinshipChildPersonIds?: readonly string[] | null | undefined;
}

/** Increment 250: a text field left out stays unchanged; blank or null clears it. */
const optionalText = <K extends string>(key: K, value: string | null | undefined) =>
  value !== undefined ? ({ [key]: value?.trim() || null } as Record<K, string | null>) : {};

/**
 * The provider interface keeps the provider read model in step with the provider product and the
 * external licensing system (increment 67; Q56, D-7): one call per provider, by the provider
 * product's id, creating or updating the record. Licensing stays outside the product for the MVP;
 * this is how its decisions (licence status, capacity) reach placement and payments.
 */
@Injectable()
export class ProviderSync {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  upsert(actor: ActorContext, externalId: string, input: ProviderSyncInput, expected?: number) {
    return this.uow.run(actor, async (tx) => {
      await assertCodes(tx, this.codes, [
        { field: 'type', table: 'provider-type', value: input.type },
        { field: 'licenceStatus', table: 'licence-status', value: input.licenceStatus },
        {
          field: 'searchAttributes.childCharacteristics',
          table: 'placement-child-characteristic',
          value: input.searchAttributes?.childCharacteristics ?? [],
        },
        {
          field: 'searchAttributes.bundledServices',
          table: 'bundled-placement-service',
          value: input.searchAttributes?.bundledServices ?? [],
        },
        { field: 'searchAttributes.genders', table: 'sex', value: input.searchAttributes?.genders ?? [] },
        {
          field: 'searchAttributes.placementStructures',
          table: 'placement-structure',
          value: input.searchAttributes?.placementStructures ?? [],
        },
        { field: 'category', table: 'placement-provider-category', value: input.category ?? null },
        {
          field: 'searchAttributes.serviceTypes',
          table: 'service-log-service-type',
          value: input.searchAttributes?.serviceTypes ?? [],
        },
      ]);
      const values = {
        name: input.name.trim(),
        type: input.type,
        licenceStatus: input.licenceStatus,
        capacity: input.capacity,
        county: input.county?.trim() || null,
        ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
        ...(input.searchAttributes !== undefined ? { searchAttributes: input.searchAttributes } : {}),
        ...optionalText('phone', input.phone),
        ...optionalText('organizationName', input.organizationName),
        ...optionalText('primaryWorker', input.primaryWorker),
        ...optionalText('programName', input.programName),
        ...(input.preferred !== undefined ? { preferred: input.preferred } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.kinshipChildPersonIds !== undefined
          ? {
              kinshipChildPersonIds:
                input.kinshipChildPersonIds === null ? null : [...new Set(input.kinshipChildPersonIds)],
            }
          : {}),
        updatedBy: actor.userId,
        updatedAt: tx.now,
      };
      const [existing] = await tx.db
        .select({ id: providerRef.id, version: providerRef.version })
        .from(providerRef)
        .where(and(eq(providerRef.agencyId, actor.agencyId), eq(providerRef.externalId, externalId)));
      // An update compares and swaps; increment 142: a create sends If-Match 0 (none yet).
      assertVersion(existing?.version ?? 0, expected, 'provider');
      const [row] = existing
        ? await tx.db
            .update(providerRef)
            .set({ ...values, version: existing.version + 1 })
            .where(and(eq(providerRef.id, existing.id), eq(providerRef.version, existing.version)))
            .returning({ id: providerRef.id, version: providerRef.version })
        : await tx.db
            .insert(providerRef)
            .values({ ...values, agencyId: actor.agencyId, externalId, createdBy: actor.userId })
            .returning({ id: providerRef.id, version: providerRef.version });
      if (!row) throw new ConcurrencyConflictError('The provider changed meanwhile. Send it again.');
      await tx.audit({
        action: existing ? 'provider.synced' : 'provider.created',
        entityType: 'provider.provider',
        entityId: row.id,
        after: { externalId, type: input.type, licenceStatus: input.licenceStatus, capacity: input.capacity },
      });
      return { id: row.id, externalId, ...values, version: row.version, created: !existing };
    });
  }
}
