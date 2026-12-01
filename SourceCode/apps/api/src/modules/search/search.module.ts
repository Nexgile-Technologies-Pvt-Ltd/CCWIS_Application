import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module.js';
import { SearchController } from './internal/search.controller.js';
import { SearchIndexModule } from './search-index.module.js';

/** Module `search`: one query contract for global and module search (engineering-standard §6.10). */
@Module({ imports: [DocumentsModule, SearchIndexModule], controllers: [SearchController] })
export class SearchModule {}
