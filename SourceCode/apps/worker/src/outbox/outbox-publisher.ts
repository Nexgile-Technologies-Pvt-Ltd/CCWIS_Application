import type pg from 'pg';

export interface OutboxMessage {
  readonly key: string;
  readonly value: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** Destination stream (Redpanda locally, managed Kafka in AWS). */
export interface EventProducer {
  send(topic: string, messages: readonly OutboxMessage[]): Promise<void>;
}

interface OutboxRow {
  id: string;
  attempts: number;
  agency_id: string;
  event_name: string;
  aggregate_id: string;
  correlation_id: string;
  occurred_at: Date;
  payload: unknown;
}

/** Retry policy (increment 129): attempts before an event is dead-lettered, and the back-off. */
export interface RetryPolicy {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
}

export const DEFAULT_RETRY: RetryPolicy = { maxAttempts: 10, baseDelayMs: 2_000, maxDelayMs: 15 * 60_000 };

/** Delay before the next attempt after `attempts` failures: doubling from the base, capped. */
export const backoffMs = (attempts: number, policy: RetryPolicy = DEFAULT_RETRY): number =>
  Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** Math.max(0, attempts - 1));

/** Topic per owning module: `config.ChangePackage.Promoted.v1` → `ccwis.config`. */
export const topicFor = (eventName: string): string => `ccwis.${eventName.split('.')[0] ?? 'unknown'}`;

/**
 * Publishes outbox rows to the stream (engineering-standard §6.5): at-least-once, in `seq` order
 * per batch, safe with several workers (SKIP LOCKED). Messages are sent before the rows are
 * stamped, so a crash re-sends rather than loses; consumers dedupe on the `event-id` header.
 * Runs as `ccwis_outbox_publisher`, which can read the outbox and stamp `published_at`, nothing else.
 *
 * Increment 129: a topic whose send fails no longer rolls the whole batch back for ever. Its events
 * get an attempt count, a last error and a next attempt time (doubling back-off); after the last
 * attempt they are dead-lettered (kept with the error, not sent) so later events can flow. While a
 * topic waits for a retry, its later events wait too, so a topic stays in order.
 */
export class OutboxPublisher {
  constructor(
    private readonly pool: pg.Pool,
    private readonly producer: EventProducer,
    private readonly batchSize = 100,
    private readonly retry: RetryPolicy = DEFAULT_RETRY,
  ) {}

  /** Publishes one batch; returns how many events were published. */
  async publishBatch(): Promise<number> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE ccwis_outbox_publisher');
      const { rows } = await client.query<OutboxRow>(
        `SELECT o.id, o.attempts, o.agency_id, o.event_name, o.aggregate_id, o.correlation_id, o.occurred_at, o.payload
           FROM audit.outbox_event o
          WHERE o.published_at IS NULL AND o.dead_lettered_at IS NULL
            AND (o.next_attempt_at IS NULL OR o.next_attempt_at <= now())
            AND NOT EXISTS (
              SELECT 1 FROM audit.outbox_event w
               WHERE w.published_at IS NULL AND w.dead_lettered_at IS NULL
                 AND w.next_attempt_at > now() AND w.seq < o.seq
                 AND split_part(w.event_name, '.', 1) = split_part(o.event_name, '.', 1))
          ORDER BY o.seq LIMIT $1 FOR UPDATE OF o SKIP LOCKED`,
        [this.batchSize],
      );
      const published: string[] = [];
      for (const [topic, group] of groupByTopic(rows)) {
        try {
          await this.producer.send(topic, group.map(toMessage));
          published.push(...group.map((r) => r.id));
        } catch (err) {
          await this.recordFailure(client, group, err);
        }
      }
      if (published.length > 0) {
        await client.query('UPDATE audit.outbox_event SET published_at = now() WHERE id = ANY($1::uuid[])', [
          published,
        ]);
      }
      await client.query('COMMIT');
      return published.length;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private async recordFailure(
    client: pg.PoolClient,
    group: readonly OutboxRow[],
    err: unknown,
  ): Promise<void> {
    for (const row of group) {
      const attempts = row.attempts + 1;
      if (attempts >= this.retry.maxAttempts) {
        await client.query(
          'UPDATE audit.outbox_event SET attempts = $2, last_error = $3, dead_lettered_at = now() WHERE id = $1',
          [row.id, attempts, errorText(err)],
        );
      } else {
        await client.query(
          `UPDATE audit.outbox_event SET attempts = $2, last_error = $3,
                  next_attempt_at = now() + ($4 || ' milliseconds')::interval WHERE id = $1`,
          [row.id, attempts, errorText(err), String(backoffMs(attempts, this.retry))],
        );
      }
    }
  }
}

/** Error text kept on the event: the error's name and message, never the payload. */
const errorText = (err: unknown): string =>
  (err instanceof Error ? `${err.name}: ${err.message}` : 'unknown error').slice(0, 500);

function groupByTopic(rows: readonly OutboxRow[]): Map<string, OutboxRow[]> {
  const groups = new Map<string, OutboxRow[]>();
  for (const row of rows) {
    const topic = topicFor(row.event_name);
    groups.set(topic, [...(groups.get(topic) ?? []), row]);
  }
  return groups;
}

function toMessage(row: OutboxRow): OutboxMessage {
  return {
    key: row.aggregate_id,
    value: JSON.stringify({
      name: row.event_name,
      aggregateId: row.aggregate_id,
      occurredAt: row.occurred_at,
      payload: row.payload,
    }),
    headers: {
      'event-id': row.id,
      'event-name': row.event_name,
      'agency-id': row.agency_id,
      'correlation-id': row.correlation_id,
    },
  };
}
