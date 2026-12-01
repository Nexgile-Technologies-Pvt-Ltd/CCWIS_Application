import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { APP_CONFIG, type AppConfig } from '../infrastructure/app-config.js';
import { runSearchConsumer } from '../modules/search/internal/search-consumer.js';
import { SearchIndexing } from '../modules/search/internal/search-indexing.js';
import { SEARCH_KINDS, type SearchKind } from '../modules/search/search.api.js';

/**
 * Increment 164: the search indexer, a worker entry point of the API codebase (engineering-standard
 * §1: same codebase, different entry points; the module indexers live behind each module's
 * contract, so the indexer runs with the modules).
 *
 *   node dist/cli/search-indexer.js            follow the stream (KAFKA_BROKERS) and index each event
 *   node dist/cli/search-indexer.js reindex    rebuild every entry of the tenant, remove stale ones
 *   node dist/cli/search-indexer.js reindex person,report   only those kinds
 *
 * Locally: node --env-file=.env apps/api/dist/cli/search-indexer.js reindex (pnpm search:reindex).
 */
const [mode = 'follow', only] = process.argv.slice(2);
const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
const config = app.get<AppConfig>(APP_CONFIG);
const indexing = app.get(SearchIndexing);
const out = (line: string) => process.stdout.write(`${line}\n`);

if (!indexing.enabled) {
  out('search-indexer: OPENSEARCH_URL is not set; nothing to do');
  await app.close();
} else if (mode === 'reindex') {
  const kinds = only ? (only.split(',') as SearchKind[]) : indexing.kinds();
  const unknown = kinds.filter((k) => !(k in SEARCH_KINDS));
  if (unknown.length) throw new Error(`Unknown kinds: ${unknown.join(', ')}`);
  const result = await indexing.reindex(config.TENANT_AGENCY_ID, kinds);
  for (const [kind, r] of result) out(`search-indexer: ${kind} indexed ${r.indexed}, removed ${r.removed}`);
  await app.close();
} else if (mode === 'follow') {
  if (!config.KAFKA_BROKERS) throw new Error('search-indexer follow needs KAFKA_BROKERS');
  const stop = await runSearchConsumer({
    brokers: config.KAFKA_BROKERS.split(','),
    awsRegion: config.KAFKA_AWS_REGION,
    events: indexing.events(),
    agencyId: config.TENANT_AGENCY_ID,
    handle: async (e) => {
      await indexing.handle(e.agencyId, e.change);
    },
    log: out,
  });
  out('search-indexer: following the event stream');
  const shutdown = async () => {
    await stop();
    await app.close();
  };
  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());
} else {
  throw new Error(`Unknown mode "${mode}": use follow or reindex`);
}
