import type pg from 'pg';
import { backoffMs, DEFAULT_RETRY, type RetryPolicy } from '../outbox/outbox-publisher.js';
import type { EmailSender } from './email-sender.js';

interface DeliveryRow {
  id: string;
  attempts: number;
  to_address: string;
  subject: string;
  body: string;
}

/** E-mail retry: fewer attempts than the event outbox; the notification stays in the inbox anyway. */
export const EMAIL_RETRY: RetryPolicy = { ...DEFAULT_RETRY, maxAttempts: 6 };

/**
 * Sends the e-mail channel's deliveries (increment 162), like the outbox publisher (increment 129):
 * pending rows whose time has come (quiet hours, back-off), across tenants, with SKIP LOCKED so
 * several workers can run. A failure counts an attempt and waits (doubling back-off); after the
 * last attempt the delivery is dead-lettered with its error. Runs as `ccwis_notify_sender`, which
 * can read deliveries and record the outcome only.
 */
export class DeliverySender {
  constructor(
    private readonly pool: pg.Pool,
    private readonly sender: EmailSender,
    private readonly batchSize = 50,
    private readonly retry: RetryPolicy = EMAIL_RETRY,
  ) {}

  /** Sends one batch; returns how many were sent. */
  async sendBatch(): Promise<number> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE ccwis_notify_sender');
      const { rows } = await client.query<DeliveryRow>(
        `SELECT id, attempts, to_address, subject, body FROM notify.delivery
          WHERE status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= now())
          ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED`,
        [this.batchSize],
      );
      let sent = 0;
      for (const row of rows) {
        try {
          await this.sender.send({ id: row.id, to: row.to_address, subject: row.subject, body: row.body });
          await client.query(
            `UPDATE notify.delivery SET status = 'sent', sent_at = now(), attempts = $2, updated_at = now() WHERE id = $1`,
            [row.id, row.attempts + 1],
          );
          sent++;
        } catch (err) {
          await this.recordFailure(client, row, err);
        }
      }
      await client.query('COMMIT');
      return sent;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private async recordFailure(client: pg.PoolClient, row: DeliveryRow, err: unknown): Promise<void> {
    const attempts = row.attempts + 1;
    const error = (err instanceof Error ? `${err.name}: ${err.message}` : 'unknown error').slice(0, 500);
    if (attempts >= this.retry.maxAttempts) {
      await client.query(
        `UPDATE notify.delivery SET status = 'dead', attempts = $2, last_error = $3, dead_lettered_at = now(),
                updated_at = now() WHERE id = $1`,
        [row.id, attempts, error],
      );
    } else {
      await client.query(
        `UPDATE notify.delivery SET attempts = $2, last_error = $3,
                next_attempt_at = now() + ($4 || ' milliseconds')::interval, updated_at = now() WHERE id = $1`,
        [row.id, attempts, error, String(backoffMs(attempts, this.retry))],
      );
    }
  }
}
