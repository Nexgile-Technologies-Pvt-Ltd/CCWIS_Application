import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { DeliverySender } from './delivery-sender.js';
import { emailSenderFromEnv } from './email-sender.js';

const POLL_MS = 5000;

/**
 * Increment 162: the e-mail channel. Polls `notify.delivery` when DATABASE_URL is set and sends
 * through the adapter chosen by NOTIFY_EMAIL (log by default: nothing leaves the machine; smtp: a
 * local development sink only; off: idle).
 */
@Injectable()
export class NotificationDeliveryService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(NotificationDeliveryService.name);
  private timer: NodeJS.Timeout | null = null;
  private pool: pg.Pool | null = null;
  private running = false;

  onApplicationBootstrap(): void {
    const url = process.env['DATABASE_URL'];
    const sender = emailSenderFromEnv(process.env);
    if (!url || !sender) {
      this.logger.log('notification e-mail idle: DATABASE_URL not set or NOTIFY_EMAIL=off');
      return;
    }
    this.pool = new pg.Pool({ connectionString: url, max: 2 });
    const deliveries = new DeliverySender(this.pool, sender);
    this.timer = setInterval(() => void this.tick(deliveries), POLL_MS);
    this.logger.log(`notification e-mail started (${sender.constructor.name})`);
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.pool?.end();
  }

  private async tick(deliveries: DeliverySender): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while ((await deliveries.sendBatch()) > 0) {
        // Drain what is due before waiting for the next tick.
      }
    } catch (err) {
      this.logger.error(`notification e-mail failed: ${err instanceof Error ? err.name : 'unknown'}`);
    } finally {
      this.running = false;
    }
  }
}
