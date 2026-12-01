import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for notifications, e-mail deliveries and preferences (increment 162; ADR-007,
 * DM1, DM8): rows are visible only to their agency, cannot be written into another agency and
 * cannot be hard-deleted. The e-mail sender role reads deliveries and records the outcome only.
 * One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

const TABLES = ['notify.notification', 'notify.delivery', 'notify.preference'] as const;

describe.skipIf(!url)('row-level security (notifications)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const delivery = uuidv7();

  const asTenant = (tenant: string | null) =>
    client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant ?? '']);
  const insert: Record<(typeof TABLES)[number], (agencyId: string) => Promise<unknown>> = {
    'notify.notification': (agencyId) =>
      client.query(
        `INSERT INTO notify.notification (id, agency_id, recipient_user_id, type, subject, body, link, trigger,
           dedupe_key, template_key, template_version, rule_ref, created_by, updated_by)
         VALUES ($1, $2, $3, 'assignment', 'SYN subject', 'SYN body', '/app/home', 'synthetic', $4,
           'synthetic', 1, 'synthetic@v1', $3, $3)`,
        [uuidv7(), agencyId, SYSTEM_USER, `synthetic:${uuidv7()}`],
      ),
    'notify.delivery': (agencyId) =>
      client.query(
        `INSERT INTO notify.delivery (id, agency_id, recipient_user_id, to_address, subject, body, created_by, updated_by)
         VALUES ($1, $2, $3, 'syn.worker@example.invalid', 'SYN subject', 'SYN body', $3, $3)`,
        [agencyId === agencyA ? delivery : uuidv7(), agencyId, SYSTEM_USER],
      ),
    'notify.preference': (agencyId) =>
      client.query(
        `INSERT INTO notify.preference (id, agency_id, user_id, created_by, updated_by) VALUES ($1, $2, $3, $3, $3)`,
        [uuidv7(), agencyId, SYSTEM_USER],
      ),
  };

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url });
    await client.connect();
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE ccwis_app');
    for (const [agency, name] of [
      [agencyA, 'SYN Agency A'],
      [agencyB, 'SYN Agency B'],
    ] as const) {
      await asTenant(agency);
      await client.query(
        `INSERT INTO platform.agency (id, name, type, time_zone, created_by, updated_by)
         VALUES ($1, $2, 'county', 'America/Chicago', $3, $3)`,
        [agency, name, SYSTEM_USER],
      );
    }
    await asTenant(agencyA);
    for (const table of TABLES) await insert[table](agencyA);
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it.each(TABLES)('shows %s rows only to their agency', async (table) => {
    await asTenant(agencyB);
    expect((await client.query(`SELECT id FROM ${table}`)).rowCount).toBe(0);
    await asTenant(agencyA);
    expect((await client.query(`SELECT id FROM ${table}`)).rowCount).toBe(1);
  });

  it.each(TABLES)('refuses a %s row written into another agency', async (table) => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insert[table](agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it.each(TABLES)('does not allow hard deletes of %s (DM8)', async (table) => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query(`DELETE FROM ${table}`)).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });

  it('lets the e-mail sender record an outcome, but not change the content', async () => {
    await client.query('SAVEPOINT sender');
    await client.query('SET LOCAL ROLE ccwis_notify_sender');
    const seen = await client.query('SELECT id FROM notify.delivery WHERE id = $1', [delivery]);
    expect(seen.rowCount).toBe(1);
    await client.query(`UPDATE notify.delivery SET status = 'sent', sent_at = now() WHERE id = $1`, [
      delivery,
    ]);
    await client.query('SAVEPOINT content');
    await expect(
      client.query(`UPDATE notify.delivery SET subject = 'forged' WHERE id = $1`, [delivery]),
    ).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT content');
    await expect(client.query('SELECT id FROM notify.notification')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT sender');
    await client.query('SET LOCAL ROLE ccwis_app');
  });
});
