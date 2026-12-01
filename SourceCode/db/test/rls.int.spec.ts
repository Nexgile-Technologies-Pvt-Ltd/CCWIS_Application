import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Proves tenant isolation by row-level security (engineering-standard §6.3, ADR-007, DM1):
 * a query without tenant context returns nothing; with context it sees only its agency; writes
 * into another agency are refused. Everything runs in one transaction that is rolled back.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (platform schema)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();

  const asTenant = (tenant: string | null) =>
    client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant ?? '']);
  const insertAgency = (id: string, name: string) =>
    client.query(
      `INSERT INTO platform.agency (id, name, type, time_zone, created_by, updated_by)
       VALUES ($1, $2, 'county', 'America/Chicago', $3, $3)`,
      [id, name, SYSTEM_USER],
    );
  const insertUnit = (agencyId: string, name: string) =>
    client.query(
      `INSERT INTO platform.org_unit (id, agency_id, level, name, created_by, updated_by)
       VALUES ($1, $2, 'office', $3, $4, $4)`,
      [uuidv7(), agencyId, name, SYSTEM_USER],
    );

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url });
    await client.connect();
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE ccwis_app');
    await asTenant(agencyA);
    await insertAgency(agencyA, 'SYN Agency A');
    await insertUnit(agencyA, 'SYN Office A1');
    await asTenant(agencyB);
    await insertAgency(agencyB, 'SYN Agency B');
    await insertUnit(agencyB, 'SYN Office B1');
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('returns nothing without a tenant context', async () => {
    await asTenant(null);
    const agencies = await client.query('SELECT id FROM platform.agency');
    const units = await client.query('SELECT id FROM platform.org_unit');
    expect(agencies.rowCount).toBe(0);
    expect(units.rowCount).toBe(0);
  });

  it('shows a tenant only its own rows', async () => {
    await asTenant(agencyA);
    const agencies = await client.query<{ id: string }>('SELECT id FROM platform.agency');
    const units = await client.query<{ name: string }>('SELECT name FROM platform.org_unit');
    expect(agencies.rows.map((r) => r.id)).toEqual([agencyA]);
    expect(units.rows.map((r) => r.name)).toEqual(['SYN Office A1']);
  });

  it('refuses writes into another tenant', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertUnit(agencyB, 'SYN Intruder')).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes (DM8 soft delete)', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM platform.org_unit')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });
});

// Increment 133 (F1): the agency's organisation levels are isolated the same way.
describe.skipIf(!url)('row-level security (platform.org_level)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const asTenant = (tenant: string | null) =>
    client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant ?? '']);
  const insertLevel = (agencyId: string, key: string) =>
    client.query(
      `INSERT INTO platform.org_level (id, agency_id, key, label, rank, created_by, updated_by)
       VALUES ($1, $2, $3, $3, 1, $4, $4)`,
      [uuidv7(), agencyId, key, SYSTEM_USER],
    );

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url });
    await client.connect();
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE ccwis_app');
    for (const [agency, key] of [
      [agencyA, 'syn-circuit'],
      [agencyB, 'syn-district'],
    ] as const) {
      await asTenant(agency);
      await client.query(
        `INSERT INTO platform.agency (id, name, type, time_zone, created_by, updated_by)
         VALUES ($1, 'SYN Agency', 'state', 'America/Chicago', $2, $2)`,
        [agency, SYSTEM_USER],
      );
      await insertLevel(agency, key);
    }
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows a tenant only its own levels, none without a tenant, and refuses cross-tenant writes', async () => {
    await asTenant(null);
    expect((await client.query('SELECT id FROM platform.org_level')).rowCount).toBe(0);
    await asTenant(agencyA);
    const keys = await client.query<{ key: string }>('SELECT key FROM platform.org_level');
    expect(keys.rows.map((r) => r.key)).toEqual(['syn-circuit']);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertLevel(agencyB, 'syn-intruder')).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM platform.org_level')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });
});
