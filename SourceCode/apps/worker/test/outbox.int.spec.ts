import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type EventProducer,
  type OutboxMessage,
  OutboxPublisher,
  topicFor,
} from '../src/outbox/outbox-publisher.js';

const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

class RecordingProducer implements EventProducer {
  readonly sent: { topic: string; messages: readonly OutboxMessage[] }[] = [];
  fail = false;

  async send(topic: string, messages: readonly OutboxMessage[]): Promise<void> {
    if (this.fail) throw new Error('synthetic broker outage');
    this.sent.push({ topic, messages });
  }
}

describe.skipIf(!url)('outbox publisher', () => {
  let pool: pg.Pool;
  const tenants = [randomUUID(), randomUUID()];
  const ids: string[] = [];

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE ccwis_app');
      for (const agency of tenants) {
        await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [agency]);
        const id = randomUUID();
        ids.push(id);
        await c.query(
          `INSERT INTO audit.outbox_event (id, agency_id, event_name, aggregate_id, correlation_id, payload)
           VALUES ($1, $2, 'config.ChangePackage.Promoted.v1', $1, 'synthetic-corr', '{"status":"promoted"}')`,
          [id, agency],
        );
      }
      await c.query('COMMIT');
    } finally {
      c.release();
    }
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('routes events to a topic per owning module', () => {
    expect(topicFor('config.ChangePackage.Promoted.v1')).toBe('ccwis.config');
  });

  it('publishes across tenants with ids and correlation in headers, then stamps the rows', async () => {
    const producer = new RecordingProducer();
    const publisher = new OutboxPublisher(pool, producer, 1000);
    while ((await publisher.publishBatch()) > 0) {
      // drain, including rows left by other test runs
    }
    const ours = producer.sent
      .flatMap((s) => s.messages)
      .filter((m) => ids.includes(m.headers['event-id'] ?? ''));
    expect(ours).toHaveLength(2);
    expect(new Set(ours.map((m) => m.headers['agency-id']))).toEqual(new Set(tenants));
    expect(ours[0]?.headers['correlation-id']).toBe('synthetic-corr');
    const { rows } = await pool.query(
      'SELECT count(*)::int AS n FROM audit.outbox_event WHERE id = ANY($1::uuid[]) AND published_at IS NOT NULL',
      [ids],
    );
    expect(rows[0].n).toBe(2);
  });

  // Increment 129: a failing topic is retried with back-off, keeps its order, and is dead-lettered
  // after the last attempt; other topics flow.
  it('retries a failing topic with back-off, then dead-letters it; other topics are published', async () => {
    const run = randomUUID().slice(0, 8);
    const bad = `synbad${run}`;
    const good = `syngood${run}`;
    const insert = async (name: string) => {
      const id = randomUUID();
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        await c.query('SET LOCAL ROLE ccwis_app');
        await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenants[0]]);
        await c.query(
          `INSERT INTO audit.outbox_event (id, agency_id, event_name, aggregate_id, correlation_id, payload)
           VALUES ($1, $2, $3, $1, 'synthetic-corr', '{}')`,
          [id, tenants[0], name],
        );
        await c.query('COMMIT');
      } finally {
        c.release();
      }
      return id;
    };
    const row = async (id: string) =>
      (
        await pool.query(
          `SELECT attempts, published_at, next_attempt_at > now() AS waiting, last_error, dead_lettered_at
             FROM audit.outbox_event WHERE id = $1`,
          [id],
        )
      ).rows[0];
    const first = await insert(`${bad}.Thing.Happened.v1`);
    const other = await insert(`${good}.Thing.Happened.v1`);
    const producer = new RecordingProducer();
    const failTopic = topicFor(`${bad}.x`);
    const send = producer.send.bind(producer);
    producer.send = async (topic, messages) => {
      if (topic === failTopic) throw new Error('synthetic broker outage');
      return send(topic, messages);
    };
    const publisher = new OutboxPublisher(pool, producer, 1000, {
      maxAttempts: 2,
      baseDelayMs: 60_000,
      maxDelayMs: 60_000,
    });
    while ((await publisher.publishBatch()) > 0) {
      // drain
    }
    expect((await row(other)).published_at).not.toBeNull();
    expect(await row(first)).toMatchObject({
      attempts: 1,
      published_at: null,
      waiting: true,
      dead_lettered_at: null,
    });
    expect((await row(first)).last_error).toMatch(/outage/);

    // A later event on the waiting topic waits too, so the topic stays in order.
    const later = await insert(`${bad}.Thing.Happened.v1`);
    await publisher.publishBatch();
    expect(await row(later)).toMatchObject({ attempts: 0, published_at: null });

    // The retry is due; it fails again and, at the last attempt, is dead-lettered.
    await pool.query(
      "UPDATE audit.outbox_event SET next_attempt_at = now() - interval '1 second' WHERE id = $1",
      [first],
    );
    await publisher.publishBatch();
    expect((await row(first)).dead_lettered_at).not.toBeNull();
    expect((await row(first)).published_at).toBeNull();
  });

  it('a broker outage is recorded on the events, not thrown (the batch is not stuck)', async () => {
    const producer = new RecordingProducer();
    const publisher = new OutboxPublisher(pool, producer, 1000);
    while ((await publisher.publishBatch()) > 0) {
      // drain what other tests left
    }
    producer.fail = true;
    await expect(publisher.publishBatch()).resolves.toBe(0);
  });
});
