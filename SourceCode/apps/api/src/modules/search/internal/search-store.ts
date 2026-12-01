import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { Client } from '@opensearch-project/opensearch';
import { AwsSigv4Signer } from '@opensearch-project/opensearch/aws';
import type { AppConfig } from '../../../infrastructure/app-config.js';
import {
  indexName,
  SEARCH_ENTITY_TYPES,
  SEARCH_KINDS,
  type SearchDocument,
  type SearchEntityType,
  type SearchKind,
} from '../search.api.js';
import { INDEX_BODY, toStored } from './search-query.js';

/** A hit as read back from the index. */
export interface StoredHit {
  readonly type: SearchEntityType;
  readonly id: string;
  readonly score: number;
  readonly kind: SearchKind;
  readonly title: string;
  readonly summary: string;
  readonly link: string;
}

/** What one indexing step changes: entries to write and ids to remove, per kind. */
export interface IndexChange {
  readonly kind: SearchKind;
  readonly docs: readonly SearchDocument[];
  readonly removed: readonly string[];
}

export const SEARCH_STORE = Symbol('SEARCH_STORE');

/** Entry ids are per kind: two kinds share an index (cases, providers), and a removal stays in its kind. */
const docId = (kind: SearchKind, id: string) => `${kind}:${id}`;
/** How long a tenant's index is taken as filled before it is counted again (increment 181). */
const FILLED_FOR_MS = 60_000;

/** OpenSearch client: SigV4-signed with the default AWS credentials on Amazon OpenSearch Service. */
function openSearchClient(node: string, region: string | undefined): Client {
  if (!region) return new Client({ node });
  return new Client({
    node,
    ...AwsSigv4Signer({ region, service: 'es', getCredentials: defaultProvider() }),
  });
}

export function searchStoreFor(config: AppConfig): SearchStore | null {
  return config.OPENSEARCH_URL
    ? new SearchStore(openSearchClient(config.OPENSEARCH_URL, config.OPENSEARCH_AWS_REGION))
    : null;
}

interface BulkItem {
  readonly [op: string]: { readonly status: number; readonly error?: { readonly type?: string } };
}

/**
 * Increment 164: the OpenSearch side of the index (ADR-0008). Entries are written with external
 * versions (the build time in milliseconds): an older build never overwrites a newer one, so
 * events handled out of order still converge on the newest state. A version conflict is expected
 * and skipped; any other failed item fails the step (the consumer retries it).
 */
export class SearchStore {
  private readonly ready = new Set<string>();
  /** Index sets known to hold entries, until this time (increment 181). */
  private readonly filled = new Map<string, number>();

  constructor(private readonly client: Client) {}

  /** Creates the tenant's index for the type with its mapping, once. */
  async ensureIndex(agencyId: string, type: SearchEntityType): Promise<string> {
    const index = indexName(agencyId, type);
    if (this.ready.has(index)) return index;
    const exists = await this.client.indices.exists({ index });
    if (!exists.body) {
      try {
        await this.client.indices.create({ index, body: INDEX_BODY as never });
      } catch (err) {
        // Two indexers creating the same index: the other one won.
        if (!/resource_already_exists/.test(String((err as { message?: string }).message))) throw err;
      }
    }
    this.ready.add(index);
    return index;
  }

  async apply(agencyId: string, changes: readonly IndexChange[], version: number): Promise<void> {
    const body: unknown[] = [];
    for (const change of changes) {
      const index = await this.ensureIndex(agencyId, SEARCH_KINDS[change.kind].type);
      for (const doc of change.docs) {
        body.push({
          index: { _index: index, _id: docId(change.kind, doc.id), version, version_type: 'external_gte' },
        });
        body.push(toStored(doc, version));
      }
      for (const id of change.removed)
        body.push({
          delete: { _index: index, _id: docId(change.kind, id), version, version_type: 'external_gte' },
        });
    }
    if (!body.length) return;
    const res = await this.client.bulk({ body: body as never });
    const failed = ((res.body.items ?? []) as BulkItem[])
      .map((item) => Object.values(item)[0]!)
      .filter((r) => r.status >= 300 && r.status !== 404 && r.status !== 409);
    if (failed.length)
      throw new Error(
        `Search index write failed (${failed.length}): ${failed[0]!.error?.type ?? failed[0]!.status}`,
      );
  }

  /** Full reindex: removes the kind's entries an earlier build wrote and this one did not. */
  async removeOlder(agencyId: string, kind: SearchKind, version: number): Promise<number> {
    const index = await this.ensureIndex(agencyId, SEARCH_KINDS[kind].type);
    const res = await this.client.deleteByQuery({
      index,
      conflicts: 'proceed',
      body: {
        query: {
          bool: { filter: [{ term: { kind } }, { range: { indexedAt: { lt: version } } }] },
        },
      } as never,
    });
    return Number((res.body as { deleted?: number }).deleted ?? 0);
  }

  /**
   * Increment 181 (video re-check 1.7): whether the tenant's indexes for the types hold any entry.
   * A missing or empty index (the indexer never ran) is not a usable search: the page then falls
   * back to basic search instead of answering "nothing found". A positive answer is kept a minute.
   */
  async hasEntries(agencyId: string, types: readonly SearchEntityType[]): Promise<boolean> {
    const index = types.map((t) => indexName(agencyId, t)).join(',');
    const known = this.filled.get(index);
    if (known !== undefined && known > Date.now()) return true;
    const res = await this.client.count({ index, ignore_unavailable: true, allow_no_indices: true });
    const has = Number((res.body as { count?: number }).count ?? 0) > 0;
    if (has) this.filled.set(index, Date.now() + FILLED_FOR_MS);
    else this.filled.delete(index);
    return has;
  }

  /** One page of ranked candidates (before the read rule trims them). */
  async search(
    agencyId: string,
    types: readonly SearchEntityType[],
    query: Record<string, unknown>,
    from: number,
    size: number,
  ): Promise<StoredHit[]> {
    const res = await this.client.search({
      index: types.map((t) => indexName(agencyId, t)).join(','),
      ignore_unavailable: true,
      allow_no_indices: true,
      body: {
        from,
        size,
        query,
        // Equal scores in a stable order, so pages do not shift between requests.
        sort: [{ _score: 'desc' }, { id: 'asc' }],
        _source: ['kind', 'id', 'title', 'summary', 'link'],
      } as never,
    });
    return (res.body.hits?.hits ?? []).map((h) => {
      const src = (h._source ?? {}) as {
        kind?: SearchKind;
        id?: string;
        title?: string;
        summary?: string;
        link?: string;
      };
      const kind = src.kind && src.kind in SEARCH_KINDS ? src.kind : 'person';
      return {
        type: SEARCH_KINDS[kind].type,
        id: src.id ?? '',
        score: Number(h._score ?? 0),
        kind,
        title: src.title ?? '',
        summary: src.summary ?? '',
        link: src.link ?? '',
      };
    });
  }

  /** Makes the latest writes searchable now (tests and the end of a full reindex). */
  async refresh(agencyId: string): Promise<void> {
    await this.client.indices.refresh({
      index: SEARCH_ENTITY_TYPES.map((t) => indexName(agencyId, t)).join(','),
      ignore_unavailable: true,
      allow_no_indices: true,
    });
  }

  /** Removes the tenant's indexes (tests only). */
  async drop(agencyId: string): Promise<void> {
    for (const t of SEARCH_ENTITY_TYPES)
      await this.client.indices.delete({ index: indexName(agencyId, t), ignore_unavailable: true });
    this.ready.clear();
    this.filled.clear();
  }
}
