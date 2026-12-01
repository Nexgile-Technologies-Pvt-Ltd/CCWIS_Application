import { document, documentCategory } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  changedRecord,
  documentLink,
  SEARCH_INDEXER_REGISTRY,
  type SearchChange,
  type SearchDocument,
  type SearchIndexer,
  type SearchIndexerRegistry,
} from '../../search/search.api.js';
import { DOCUMENT_EVENTS } from '../documents.api.js';

const DOCUMENT_RECORD = 'documents.document';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The searchable words of a document's index fields (increment 161): text, numbers, dates; never ids. */
export function indexFieldText(fields: Readonly<Record<string, unknown>>): string[] {
  const out: string[] = [];
  const add = (v: unknown) => {
    if (typeof v === 'string' && v.trim() && !UUID.test(v.trim())) out.push(v.trim());
    else if (typeof v === 'number' && Number.isFinite(v)) out.push(String(v));
    else if (Array.isArray(v)) v.forEach(add);
  };
  Object.values(fields).forEach(add);
  return out;
}

/**
 * Increment 164: the document entries of global search: the title, the category and the index
 * fields of increment 161 (document date, received from, type, keywords). File contents are not
 * indexed. A deleted or purged document has no entry. A hit is shown only when the document's
 * category and its record are readable (`canReadDocument`, increment 140).
 */
@Injectable()
export class DocumentSearchIndexer implements SearchIndexer, OnModuleInit {
  readonly kind = 'document' as const;
  readonly recordTypes = [DOCUMENT_RECORD];
  readonly events = [
    DOCUMENT_EVENTS.uploadRequested,
    DOCUMENT_EVENTS.scanned,
    DOCUMENT_EVENTS.versionAdded,
    DOCUMENT_EVENTS.deleted,
  ];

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
      .select({ id: document.id })
      .from(document)
      .where(and(...live(), after ? gt(document.id, after) : undefined))
      .orderBy(asc(document.id))
      .limit(limit);
    return rows.map((r) => r.id);
  }

  async build(tx: Tx, ids: readonly string[]): Promise<SearchDocument[]> {
    if (!ids.length) return [];
    const rows = await tx.db
      .select({
        id: document.id,
        title: document.title,
        subjectType: document.subjectType,
        subjectId: document.subjectId,
        indexFields: document.indexFields,
        scanStatus: document.scanStatus,
        category: documentCategory.label,
      })
      .from(document)
      .innerJoin(documentCategory, eq(documentCategory.id, document.categoryId))
      .where(and(inArray(document.id, [...ids]), ...live()));
    return rows.map((d): SearchDocument => ({
      kind: 'document',
      id: d.id,
      title: d.title,
      summary: ['Document', d.category].join(' · '),
      names: [],
      identifiers: [],
      birthDates: [],
      text: [d.category, ...indexFieldText(d.indexFields)],
      status: d.scanStatus,
      link: documentLink(d.subjectType, d.subjectId),
      acl: { orgUnitId: null, assigneeIds: [], restricted: false, sealed: false },
    }));
  }
}

/** Not deleted, not purged by retention. */
const live = () => [isNull(document.deletedAt), isNull(document.purgedAt)];
