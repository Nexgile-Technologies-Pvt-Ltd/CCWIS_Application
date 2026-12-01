import { CLOCK, type Clock, systemClock } from '@ccwis/contracts';
import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { APP_CONFIG, type AppConfig, loadAppConfig } from './app-config.js';
import { RecordChangeFeed } from './record-changes.js';
import { UnitOfWork } from './unit-of-work.js';

export const PG_POOL = Symbol('PG_POOL');

class PoolCloser implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

/** Process-wide infrastructure: configuration, clock, connection pool, the unit of work and its record change feed. */
@Global()
@Module({
  providers: [
    { provide: APP_CONFIG, useFactory: () => loadAppConfig() },
    { provide: CLOCK, useValue: systemClock },
    {
      provide: PG_POOL,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new pg.Pool({ connectionString: config.DATABASE_URL, max: 10 }),
    },
    // Increment 164: the record types read models watch (the search indexers register theirs).
    { provide: RecordChangeFeed, useValue: new RecordChangeFeed() },
    {
      provide: UnitOfWork,
      inject: [PG_POOL, CLOCK, RecordChangeFeed],
      useFactory: (pool: pg.Pool, clock: Clock, feed: RecordChangeFeed) => new UnitOfWork(pool, clock, feed),
    },
    PoolCloser,
  ],
  exports: [APP_CONFIG, CLOCK, PG_POOL, UnitOfWork, RecordChangeFeed],
})
export class InfrastructureModule {}
