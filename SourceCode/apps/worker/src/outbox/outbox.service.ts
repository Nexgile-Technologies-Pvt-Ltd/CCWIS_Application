import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { KafkaEventProducer } from './kafka-producer.js';
import { OutboxPublisher } from './outbox-publisher.js';

const POLL_MS = 1000;

/**
 * Polls the outbox when DATABASE_URL and KAFKA_BROKERS are configured; otherwise stays idle so the
 * worker can boot in environments without a stream (tests, previews).
 */
@Injectable()
export class OutboxService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxService.name);
  private timer: NodeJS.Timeout | null = null;
  private pool: pg.Pool | null = null;
  private producer: KafkaEventProducer | null = null;
  private running = false;

  onApplicationBootstrap(): void {
    const url = process.env['DATABASE_URL'];
    const brokers = process.env['KAFKA_BROKERS'];
    if (!url || !brokers) {
      this.logger.log('outbox publisher idle: DATABASE_URL or KAFKA_BROKERS not set');
      return;
    }
    this.pool = new pg.Pool({ connectionString: url, max: 2 });
    this.producer = new KafkaEventProducer(brokers.split(','), process.env['KAFKA_AWS_REGION'] || undefined);
    const publisher = new OutboxPublisher(this.pool, this.producer);
    this.timer = setInterval(() => void this.tick(publisher), POLL_MS);
    this.logger.log('outbox publisher started');
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.producer?.close();
    await this.pool?.end();
  }

  private async tick(publisher: OutboxPublisher): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while ((await publisher.publishBatch()) > 0) {
        // Drain the backlog before waiting for the next tick.
      }
    } catch (err) {
      this.logger.error(`outbox publish failed: ${err instanceof Error ? err.name : 'unknown'}`);
    } finally {
      this.running = false;
    }
  }
}
