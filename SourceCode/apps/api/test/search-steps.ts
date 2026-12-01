import { SearchIndexing } from '../src/modules/search/internal/search-indexing.js';
import { SEARCH_STORE, type SearchStore } from '../src/modules/search/internal/search-store.js';
import { type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 164: hands every outbox event after the cursor to the search indexer, in order (what
 * the stream consumer does once the worker has published them), and makes the writes searchable.
 * Returns the new cursor.
 */
export async function drainToIndex(t: TestTenant, after: number): Promise<number> {
  const events = await tenantQuery<{
    seq: string;
    event_name: string;
    aggregate_id: string;
    payload: object;
  }>(
    t.pool,
    t.agencyId,
    'SELECT seq, event_name, aggregate_id, payload FROM audit.outbox_event WHERE seq > $1 ORDER BY seq',
    [after],
  );
  const indexing = t.app.get(SearchIndexing);
  const wanted = new Set(indexing.events());
  let cursor = after;
  for (const e of events) {
    cursor = Number(e.seq);
    if (wanted.has(e.event_name))
      await indexing.handle(t.agencyId, {
        name: e.event_name,
        aggregateId: e.aggregate_id,
        payload: e.payload as Record<string, unknown>,
      });
  }
  await t.app.get<SearchStore>(SEARCH_STORE).refresh(t.agencyId);
  return cursor;
}
