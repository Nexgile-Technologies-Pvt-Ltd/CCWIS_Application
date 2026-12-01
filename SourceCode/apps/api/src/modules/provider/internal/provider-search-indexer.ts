import { providerMember, providerRef } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, gt, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  changedRecord,
  fullName,
  SEARCH_INDEXER_REGISTRY,
  type SearchChange,
  type SearchDocument,
  type SearchIndexer,
  type SearchIndexerRegistry,
  webLink,
} from '../../search/search.api.js';

/**
 * Increment 164: the provider entries of global search (the provider read model, Q8-1): the
 * provider's name and id, type, licence status, county and the names of its current household
 * members (the caregivers a worker may know the home by). Providers are agency records: the
 * provider read permission decides who sees them.
 */
@Injectable()
export class ProviderSearchIndexer implements SearchIndexer, OnModuleInit {
  readonly kind = 'provider' as const;
  readonly recordTypes = ['provider.provider'];
  readonly events: readonly string[] = [];

  constructor(@Inject(SEARCH_INDEXER_REGISTRY) private readonly registry: SearchIndexerRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  affected(_tx: Tx, change: SearchChange): Promise<string[]> {
    const own = changedRecord(change, this.recordTypes);
    return Promise.resolve(own ? [own] : []);
  }

  async ids(tx: Tx, after: string | null, limit: number): Promise<string[]> {
    const rows = await tx.db
      .select({ id: providerRef.id })
      .from(providerRef)
      .where(and(isNull(providerRef.deletedAt), after ? gt(providerRef.id, after) : undefined))
      .orderBy(asc(providerRef.id))
      .limit(limit);
    return rows.map((r) => r.id);
  }

  async build(tx: Tx, ids: readonly string[]): Promise<SearchDocument[]> {
    if (!ids.length) return [];
    const rows = await tx.db
      .select()
      .from(providerRef)
      .where(and(inArray(providerRef.id, [...ids]), isNull(providerRef.deletedAt)));
    if (!rows.length) return [];
    const members = await tx.db
      .select({
        providerId: providerMember.providerRefId,
        given: providerMember.givenName,
        family: providerMember.familyName,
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
      );
    return rows.map((p): SearchDocument => ({
      kind: 'provider',
      id: p.id,
      title: p.name,
      summary: ['Provider', p.type, p.licenceStatus, p.county].filter(Boolean).join(' · '),
      names: [
        p.name,
        ...members.filter((m) => m.providerId === p.id).map((m) => fullName(m.given, m.family)),
      ],
      identifiers: [p.externalId],
      birthDates: [],
      text: [p.type, p.licenceStatus, p.county].filter((v): v is string => Boolean(v)),
      status: p.licenceStatus,
      link: webLink('provider', p.id),
      acl: { orgUnitId: null, assigneeIds: [], restricted: false, sealed: false },
    }));
  }
}
