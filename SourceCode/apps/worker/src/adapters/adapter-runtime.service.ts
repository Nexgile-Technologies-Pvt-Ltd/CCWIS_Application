import { systemClock } from '@ccwis/contracts';
import { ADAPTER_CATALOGUE } from '@ccwis/engine-interfaces';
import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { AdapterDelivery } from './adapter-delivery.js';
import { AdapterRouter } from './adapter-router.js';
import { EnvEndpointDirectory, EnvSecretResolver } from './endpoints.js';
import { FileTransport, TransportRegistry } from './transports.js';

const POLL_MS = 5_000;

/**
 * The adapter runtime (increment 166): routes outbox events to the exchange log and delivers due
 * messages. Starts when DATABASE_URL and ADAPTER_FILE_ROOT (the only real transport of this
 * release) are set; otherwise stays idle, like the outbox publisher. No external endpoint exists.
 */
@Injectable()
export class AdapterRuntimeService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(AdapterRuntimeService.name);
  private timer: NodeJS.Timeout | null = null;
  private pool: pg.Pool | null = null;
  private running = false;

  onApplicationBootstrap(): void {
    const url = process.env['DATABASE_URL'];
    if (!url || !process.env['ADAPTER_FILE_ROOT']) {
      this.logger.log('adapter runtime idle: DATABASE_URL or ADAPTER_FILE_ROOT not set');
      return;
    }
    this.pool = new pg.Pool({ connectionString: url, max: 2 });
    const router = new AdapterRouter(this.pool, ADAPTER_CATALOGUE, systemClock);
    const delivery = new AdapterDelivery(
      this.pool,
      ADAPTER_CATALOGUE,
      new TransportRegistry([new FileTransport()]),
      new EnvEndpointDirectory(),
      new EnvSecretResolver(),
      systemClock,
    );
    this.timer = setInterval(() => void this.tick(router, delivery), POLL_MS);
    this.logger.log('adapter runtime started');
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.pool?.end();
  }

  private async tick(router: AdapterRouter, delivery: AdapterDelivery): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await router.route();
      await delivery.deliver();
    } catch (err) {
      // Names only: no payload or partner data in logs (engineering-standard §7.3).
      this.logger.error(`adapter runtime tick failed: ${err instanceof Error ? err.name : 'unknown'}`);
    } finally {
      this.running = false;
    }
  }
}
