import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { APP_CONFIG, type AppConfig } from '../infrastructure/app-config.js';
import { SYSTEM_USER_ID } from '../modules/platform/platform.api.js';
import { JobRunner } from '../modules/workflow/internal/job-runner.js';

/**
 * Scheduled jobs (increment 64): runs every job that is due for the tenant named by
 * TENANT_AGENCY_ID. The deployment's scheduler starts it once a day (a Kubernetes CronJob in the
 * Helm chart); each job decides from its own agency settings whether it is due, and a period runs
 * once. Locally: node --env-file=.env apps/api/dist/cli/jobs.js
 */
const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
const config = app.get<AppConfig>(APP_CONFIG);
const outcomes = await app
  .get(JobRunner)
  .runDue({ agencyId: config.TENANT_AGENCY_ID, userId: SYSTEM_USER_ID, correlationId: 'jobs' });
for (const o of outcomes)
  process.stdout.write(
    `jobs: ${o.job} ${o.period ?? ''} ${o.status}${o.result ? ` ${JSON.stringify(o.result)}` : ''}\n`,
  );
await app.close();
if (outcomes.some((o) => o.status === 'failed')) process.exitCode = 1;
