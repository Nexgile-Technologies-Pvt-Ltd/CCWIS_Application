import { CLOCK, type Clock } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { RECORD_CHANGED, RecordChangeFeed } from '../../../infrastructure/record-changes.js';
import { type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SYSTEM_USER_ID } from '../../platform/platform.api.js';
import type { SearchChange, SearchIndexer, SearchIndexerRegistry, SearchKind } from '../search.api.js';
import { type IndexChange, SEARCH_STORE, type SearchStore } from './search-store.js';

const REINDEX_PAGE = 200;

export interface IndexOutcome {
  readonly indexed: number;
  readonly removed: number;
}

/**
 * Increment 164: the search indexer. Modules register one indexer per kind of record; for each
 * event from the stream the indexer asks every module which of its records the event touches,
 * rebuilds those entries from the database (in one tenant transaction, as the system) and writes
 * them to OpenSearch. Rebuilding from the current state makes it idempotent: an event delivered
 * twice, or late, writes the same entry. A full reindex rebuilds every kind and removes entries no
 * longer built (deleted, merged or expunged records).
 */
@Injectable()
export class SearchIndexing implements SearchIndexerRegistry {
  private readonly indexers = new Map<SearchKind, SearchIndexer>();

  constructor(
    private readonly uow: UnitOfWork,
    private readonly feed: RecordChangeFeed,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(SEARCH_STORE) private readonly store: SearchStore | null,
  ) {}

  register(indexer: SearchIndexer): void {
    if (this.indexers.has(indexer.kind))
      throw new Error(`Search indexer for "${indexer.kind}" is registered twice`);
    this.indexers.set(indexer.kind, indexer);
    this.feed.watch(indexer.recordTypes);
  }

  /** Whether OpenSearch is configured. */
  get enabled(): boolean {
    return this.store !== null;
  }

  kinds(): SearchKind[] {
    return [...this.indexers.keys()];
  }

  /** The event names the indexer consumes (the stream topics follow from them). */
  events(): string[] {
    return [...new Set([RECORD_CHANGED, ...[...this.indexers.values()].flatMap((i) => i.events)])];
  }

  /** Re-indexes what one event touched. */
  async handle(agencyId: string, change: SearchChange): Promise<IndexOutcome> {
    if (!this.store) return { indexed: 0, removed: 0 };
    const version = this.clock.now().getTime();
    const changes = await this.system(agencyId, async (tx) => {
      const out: IndexChange[] = [];
      for (const indexer of this.indexers.values()) {
        const ids = [...new Set(await indexer.affected(tx, change))];
        if (ids.length) out.push(await rebuild(tx, indexer, ids));
      }
      return out;
    });
    await this.store.apply(agencyId, changes, version);
    return count(changes);
  }

  /** Rebuilds every entry of the kinds (all kinds by default) and removes the stale ones. */
  async reindex(
    agencyId: string,
    kinds: readonly SearchKind[] = this.kinds(),
  ): Promise<Map<SearchKind, IndexOutcome>> {
    const out = new Map<SearchKind, IndexOutcome>();
    if (!this.store) return out;
    for (const kind of kinds) {
      const indexer = this.indexers.get(kind);
      if (!indexer) throw new Error(`No search indexer for "${kind}"`);
      const version = this.clock.now().getTime();
      let after: string | null = null;
      let indexed = 0;
      for (;;) {
        const page: { ids: string[]; change: IndexChange | null } = await this.system(
          agencyId,
          async (tx) => {
            const ids = await indexer.ids(tx, after, REINDEX_PAGE);
            return { ids, change: ids.length ? await rebuild(tx, indexer, ids) : null };
          },
        );
        if (page.change) {
          await this.store.apply(agencyId, [page.change], version);
          indexed += page.change.docs.length;
        }
        if (page.ids.length < REINDEX_PAGE) break;
        after = page.ids.at(-1)!;
      }
      await this.store.refresh(agencyId);
      const removed = await this.store.removeOlder(agencyId, kind, version);
      out.set(kind, { indexed, removed });
    }
    await this.store.refresh(agencyId);
    return out;
  }

  private system<T>(agencyId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.uow.run({ agencyId, userId: SYSTEM_USER_ID, correlationId: 'search-indexer' }, work);
  }
}

async function rebuild(tx: Tx, indexer: SearchIndexer, ids: readonly string[]): Promise<IndexChange> {
  const docs = (await indexer.build(tx, ids)).filter((d) => d.kind === indexer.kind);
  const built = new Set(docs.map((d) => d.id));
  return { kind: indexer.kind, docs, removed: ids.filter((id) => !built.has(id)) };
}

const count = (changes: readonly IndexChange[]): IndexOutcome => ({
  indexed: changes.reduce((n, c) => n + c.docs.length, 0),
  removed: changes.reduce((n, c) => n + c.removed.length, 0),
});
