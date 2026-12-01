import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for person merges (increment 158; ADR-007, DM1): merges are visible only to their
 * agency, cannot be written into another agency and cannot be hard-deleted; the table's changes are
 * captured in the row audit. One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (person merges)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const survivor = uuidv7();
  const merged = uuidv7();
  const mergeId = uuidv7();

  const asTenant = (tenant: string | null) =>
    client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant ?? '']);
  const insertMerge = (agencyId: string, id = uuidv7()) =>
    client.query(
      `INSERT INTO person.person_merge (id, agency_id, survivor_id, merged_id, status, reason, requested_by,
         requested_at, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'requested', 'SYN duplicate', $5, now(), $5, $5)`,
      [id, agencyId, survivor, merged, SYSTEM_USER],
    );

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
    for (const [id, n] of [
      [survivor, 'SYN-P-158A'],
      [merged, 'SYN-P-158B'],
    ] as const)
      await client.query(
        `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
         VALUES ($1, $2, $3, 'Avery', 'Testcase', $4, $4)`,
        [id, agencyA, n, SYSTEM_USER],
      );
    await insertMerge(agencyA, mergeId);
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows merges only to their agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM person.person_merge')).rowCount).toBe(0);
    await asTenant(agencyA);
    expect((await client.query('SELECT id FROM person.person_merge')).rowCount).toBe(1);
  });

  it('refuses a merge written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertMerge(agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes (DM8 soft delete)', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM person.person_merge')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });

  it('captures the merge in the row audit', async () => {
    const rows = await client.query('SELECT action FROM audit.row_change WHERE row_id = $1', [mergeId]);
    expect(rows.rows.map((r: { action: string }) => r.action)).toEqual(['insert']);
  });
});
