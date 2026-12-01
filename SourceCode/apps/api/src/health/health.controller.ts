import type { Health } from '@ccwis/contracts';
import { Controller, Get, Inject, Optional, ServiceUnavailableException } from '@nestjs/common';
import type pg from 'pg';
import { PG_POOL } from '../infrastructure/infrastructure.module.js';
import { Public } from '../modules/platform/platform.api.js';

@Controller('health')
export class HealthController {
  /** Optional: the HTTP core runs without a database in its own tests. */
  constructor(@Optional() @Inject(PG_POOL) private readonly pool?: pg.Pool) {}

  /** Liveness: the process answers. */
  @Public()
  @Get()
  get(): Health {
    return { status: 'ok', service: 'api', version: process.env['APP_VERSION'] ?? '0.0.0' };
  }

  /**
   * Readiness (docs/plans/aws-deployment-plan.md, phase 1): the database answers, so the load
   * balancer sends traffic only to pods that can serve it. Says nothing about the data.
   */
  @Public()
  @Get('ready')
  async ready(): Promise<Health> {
    try {
      if (!this.pool) throw new Error('no database configured');
      await this.pool.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException('The database is not reachable.');
    }
    return this.get();
  }
}
