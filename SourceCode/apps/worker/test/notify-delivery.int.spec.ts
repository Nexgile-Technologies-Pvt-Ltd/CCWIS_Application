import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DeliverySender } from '../src/notify/delivery-sender.js';
import type { EmailMessage, EmailSender } from '../src/notify/email-sender.js';

const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
const SYSTEM = '00000000-0000-7000-8000-000000000000';

class RecordingSender implements EmailSender {
  readonly sent: EmailMessage[] = [];
  failFor = new Set<string>();

  async send(message: EmailMessage): Promise<void> {
    if (this.failFor.has(message.id)) throw new Error('synthetic mail outage');
    this.sent.push(message);
  }
}

/**
 * Increment 162: the e-mail channel's delivery outbox. Due deliveries are sent across tenants as
 * `ccwis_notify_sender`; one held for quiet hours waits; a failing one is retried with back-off and
 * dead-lettered after the last attempt, while others go out. Synthetic data only.
 */
describe.skipIf(!url)('notification e-mail deliveries', () => {
  let pool: pg.Pool;
  const agency = randomUUID();
  const ids = { due: randomUUID(), held: randomUUID(), failing: randomUUID() };

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE ccwis_app');
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [agency]);
      await c.query(
        `INSERT INTO platform.agency (id, name, type, time_zone, created_by, updated_by)
         VALUES ($1, 'SYN Mail Agency', 'county', 'America/Chicago', $2, $2)`,
        [agency, SYSTEM],
      );
      for (const [name, id] of Object.entries(ids))
        await c.query(
          `INSERT INTO notify.delivery (id, agency_id, recipient_user_id, to_address, subject, body, next_attempt_at,
             created_by, updated_by)
           VALUES ($1, $2, $3, 'syn.worker@example.test', $4, 'SYN body', $5, $3, $3)`,
          [
            id,
            agency,
            SYSTEM,
            `CCWIS: SYN ${name}`,
            name === 'held' ? new Date(Date.now() + 3_600_000) : null,
          ],
        );
      await c.query('COMMIT');
    } finally {
      c.release();
    }
  });

  afterAll(async () => {
    await pool?.end();
  });

  const row = async (id: string) =>
    (
      await pool.query<{
        status: string;
        attempts: number;
        last_error: string | null;
        next_attempt_at: Date | null;
      }>('SELECT status, attempts, last_error, next_attempt_at FROM notify.delivery WHERE id = $1', [id])
    ).rows[0]!;

  it('sends what is due, keeps what quiet hours hold, retries and then dead-letters a failure', async () => {
    const sender = new RecordingSender();
    sender.failFor.add(ids.failing);
    const deliveries = new DeliverySender(pool, sender, 500, {
      maxAttempts: 2,
      baseDelayMs: 1000,
      maxDelayMs: 1000,
    });
    while ((await deliveries.sendBatch()) > 0) {
      // drain, including rows left by other runs
    }
    expect(sender.sent.map((m) => m.id)).toContain(ids.due);
    expect(sender.sent.map((m) => m.id)).not.toContain(ids.held);
    expect((await row(ids.due)).status).toBe('sent');
    expect((await row(ids.held)).status).toBe('pending');
    const failed = await row(ids.failing);
    expect(failed).toMatchObject({
      status: 'pending',
      attempts: 1,
      last_error: 'Error: synthetic mail outage',
    });
    await new Promise((r) => setTimeout(r, 1100));
    await deliveries.sendBatch();
    expect(await row(ids.failing)).toMatchObject({ status: 'dead', attempts: 2 });
  });
});
