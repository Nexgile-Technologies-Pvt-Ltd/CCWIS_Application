import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { CODE_TABLE_READER, PRODUCT_DEFAULTS_LOADER } from './config.api.js';
import { DbProductDefaultsLoader } from './internal/product-defaults.js';
import { ChangePackageController } from './internal/change-package.controller.js';
import { ChangePackageService } from './internal/change-package.service.js';
import { CodeTableController, DbCodeTableReader } from './internal/code-table.controller.js';

/** Module `config`: configuration objects, versions, change packages, promotion, code tables (ADR-0004). */
@Module({
  imports: [AuthzModule, PlatformModule],
  controllers: [ChangePackageController, CodeTableController],
  providers: [
    ChangePackageService,
    DbCodeTableReader,
    { provide: CODE_TABLE_READER, useExisting: DbCodeTableReader },
    { provide: PRODUCT_DEFAULTS_LOADER, useClass: DbProductDefaultsLoader },
  ],
  exports: [CODE_TABLE_READER, PRODUCT_DEFAULTS_LOADER],
})
export class ConfigModule {}
