import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { ProviderController } from './internal/provider.controller.js';
import { ProviderDirectoryService } from './internal/provider.directory.js';
import { ProviderHouseholds } from './internal/provider-household.js';
import { ConfigModule } from '../config/config.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { ProviderSync } from './internal/provider-sync.js';
import { PROVIDER_DIRECTORY } from './provider.api.js';
import { SearchIndexModule } from '../search/search-index.module.js';
import { ProviderSearchIndexer } from './internal/provider-search-indexer.js';
import { PersonModule } from '../person/person.module.js';
import { ProviderPersonMerge } from './internal/provider-person-merge.js';

/** Module `provider`: the provider read model used for placement (data model §2.12). */
@Module({
  imports: [SearchIndexModule, PlatformModule, AuthzModule, ConfigModule, WorkflowModule, PersonModule],
  controllers: [ProviderController],
  providers: [
    ProviderPersonMerge,
    ProviderSearchIndexer,
    ProviderDirectoryService,
    ProviderHouseholds,
    ProviderSync,
    { provide: PROVIDER_DIRECTORY, useExisting: ProviderDirectoryService },
  ],
  exports: [PROVIDER_DIRECTORY],
})
export class ProviderModule {}
