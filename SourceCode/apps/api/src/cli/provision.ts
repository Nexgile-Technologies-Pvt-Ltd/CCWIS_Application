import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { APP_CONFIG, type AppConfig } from '../infrastructure/app-config.js';
import { UnitOfWork } from '../infrastructure/unit-of-work.js';
import { PRODUCT_DEFAULTS_LOADER, type ProductDefaultsLoader } from '../modules/config/config.api.js';
import { SYSTEM_USER_ID } from '../modules/platform/platform.api.js';

/**
 * Provisioning: loads the product-default configuration into the tenant named by TENANT_AGENCY_ID.
 * Run after migrations: node --env-file=.env apps/api/dist/cli/provision.js
 */
const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
const config = app.get<AppConfig>(APP_CONFIG);
const loader = app.get<ProductDefaultsLoader>(PRODUCT_DEFAULTS_LOADER);
const result = await app
  .get(UnitOfWork)
  .run({ agencyId: config.TENANT_AGENCY_ID, userId: SYSTEM_USER_ID, correlationId: 'provision' }, (tx) =>
    loader.load(tx),
  );
process.stdout.write(
  `provision: product defaults ${result.release} ${result.loaded ? 'loaded' : 'already present'}\n`,
);
await app.close();
