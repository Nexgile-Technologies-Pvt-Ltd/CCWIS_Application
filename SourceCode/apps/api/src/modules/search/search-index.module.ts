import { Module } from '@nestjs/common';
import { APP_CONFIG } from '../../infrastructure/app-config.js';
import { SearchIndexing } from './internal/search-indexing.js';
import { SEARCH_STORE, searchStoreFor } from './internal/search-store.js';
import { SEARCH_INDEXER_REGISTRY } from './search.api.js';

/**
 * Module `search`, indexing half (increment 164): the indexer registry the other modules register
 * their indexers with, and the OpenSearch store. It imports no domain module, so every domain
 * module can import it; the query half (`search.module.ts`) also needs the documents module.
 */
@Module({
  providers: [
    { provide: SEARCH_STORE, inject: [APP_CONFIG], useFactory: searchStoreFor },
    SearchIndexing,
    { provide: SEARCH_INDEXER_REGISTRY, useExisting: SearchIndexing },
  ],
  exports: [SEARCH_INDEXER_REGISTRY, SEARCH_STORE, SearchIndexing],
})
export class SearchIndexModule {}
