import { vendor } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { asc, gt, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  changedRecord,
  SEARCH_INDEXER_REGISTRY,
  type SearchChange,
  type SearchDocument,
  type SearchIndexer,
  type SearchIndexerRegistry,
  webLink,
} from '../../search/search.api.js';
import { FINANCE_EVENTS } from '../finance.api.js';
import { VENDOR_RECORD } from './vendors.js';

/**
 * Increment 164: the vendor entries of global search (shown with providers): the legal name and
 * the statewide vendor number. The tax id is never indexed, not even its last digits. The vendor
 * read permission decides who sees them.
 */
@Injectable()
export class VendorSearchIndexer implements SearchIndexer, OnModuleInit {
  readonly kind = 'vendor' as const;
  readonly recordTypes = [VENDOR_RECORD];
  readonly events = [FINANCE_EVENTS.vendorNumberRequested];

  constructor(@Inject(SEARCH_INDEXER_REGISTRY) private readonly registry: SearchIndexerRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  affected(_tx: Tx, change: SearchChange): Promise<string[]> {
    const own = changedRecord(change, this.recordTypes);
    if (own) return Promise.resolve([own]);
    return Promise.resolve(
      (this.events as readonly string[]).includes(change.name) ? [change.aggregateId] : [],
    );
  }

  async ids(tx: Tx, after: string | null, limit: number): Promise<string[]> {
    const rows = await tx.db
      .select({ id: vendor.id })
      .from(vendor)
      .where(after ? gt(vendor.id, after) : undefined)
      .orderBy(asc(vendor.id))
      .limit(limit);
    return rows.map((r) => r.id);
  }

  async build(tx: Tx, ids: readonly string[]): Promise<SearchDocument[]> {
    if (!ids.length) return [];
    const rows = await tx.db
      .select({
        id: vendor.id,
        legalName: vendor.legalName,
        vendorNumber: vendor.vendorNumber,
        status: vendor.status,
      })
      .from(vendor)
      .where(inArray(vendor.id, [...ids]));
    return rows.map((v): SearchDocument => ({
      kind: 'vendor',
      id: v.id,
      title: v.legalName,
      summary: ['Vendor', v.vendorNumber, v.status].filter(Boolean).join(' · '),
      names: [v.legalName],
      identifiers: v.vendorNumber ? [v.vendorNumber] : [],
      birthDates: [],
      text: [],
      status: v.status,
      link: webLink('vendor', v.id),
      acl: { orgUnitId: null, assigneeIds: [], restricted: false, sealed: false },
    }));
  }
}
