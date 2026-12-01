import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 222 (Q12): the staff work phone on `authz.app_user` keeps the table's tenant isolation
 * (ADR-007, DM1) and row audit (increment 136), and the database refuses a malformed phone or an
 * extension without a phone. One transaction, rolled back. Synthetic data only (555-01xx).
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security and audit (staff phone)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const userA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const refused = async (sql: string, params: unknown[], pattern: RegExp) => {
    await client.query('SAVEPOINT s');
    await expect(client.query(sql, params)).rejects.toThrow(pattern);
    await client.query('ROLLBACK TO SAVEPOINT s');
  };

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url });
    await client.connect();
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE ccwis_app');
    await client.query(`SELECT set_config('app.user_id', $1, true)`, [SYSTEM_USER]);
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
    await client.query(
      `INSERT INTO authz.app_user (id, agency_id, subject, display_name, email, phone, phone_extension,
         created_by, updated_by)
       VALUES ($1, $2, 'syn-222', 'SYN Worker 222', 'syn.worker.222@example.test', '555-0122', '12', $3, $3)`,
      [userA, agencyA, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows the phone only to the user’s agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT phone FROM authz.app_user WHERE id = $1', [userA])).rowCount).toBe(0);
    await asTenant(agencyA);
    const { rows } = await client.query('SELECT phone, phone_extension FROM authz.app_user WHERE id = $1', [
      userA,
    ]);
    expect(rows).toEqual([{ phone: '555-0122', phone_extension: '12' }]);
  });

  it('cannot change another agency’s phone', async () => {
    await asTenant(agencyB);
    const r = await client.query(`UPDATE authz.app_user SET phone = '555-0199' WHERE id = $1`, [userA]);
    expect(r.rowCount).toBe(0);
    await asTenant(agencyA);
    const { rows } = await client.query('SELECT phone FROM authz.app_user WHERE id = $1', [userA]);
    expect(rows[0].phone).toBe('555-0122');
  });

  it('refuses a malformed phone and an extension without a phone', async () => {
    await asTenant(agencyA);
    await refused(
      `UPDATE authz.app_user SET phone = 'call me' WHERE id = $1`,
      [userA],
      /app_user_phone_format/,
    );
    await refused(
      `UPDATE authz.app_user SET phone_extension = 'x12' WHERE id = $1`,
      [userA],
      /app_user_phone_extension_format/,
    );
    await refused(
      `UPDATE authz.app_user SET phone = NULL WHERE id = $1`,
      [userA],
      /app_user_phone_extension_format/,
    );
  });

  it('records a phone change in the row audit (increment 136), unmasked', async () => {
    await asTenant(agencyA);
    await client.query(
      `UPDATE authz.app_user SET phone = '(555) 012-0123', phone_extension = NULL WHERE id = $1`,
      [userA],
    );
    const { rows } = await client.query<{ before: Record<string, unknown>; after: Record<string, unknown> }>(
      `SELECT before, after FROM audit.row_change WHERE row_id = $1 AND action = 'update' ORDER BY seq`,
      [userA],
    );
    expect(rows.at(-1)).toEqual({
      before: { phone: '555-0122', phone_extension: '12' },
      after: { phone: '(555) 012-0123', phone_extension: null },
    });
  });
});
