import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for the quick person cards on a service case (increment 190, ROH-27; ADR-007,
 * DM1): visible only to their agency, never written into another agency, never hard-deleted,
 * captured in the row audit. One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (case quick person cards)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const insertCard = (agencyId: string) =>
    client.query(
      `INSERT INTO casework.case_quick_person (id, agency_id, case_id, given_name, family_name, roles, status,
         workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, 'SYN Quick', 'SYN Card', ARRAY['child'], 'open', 1, $4, $4)`,
      [uuidv7(), agencyId, caseA, SYSTEM_USER],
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
    await client.query(
      `INSERT INTO casework.service_case (id, agency_id, case_number, status, workflow_key, workflow_version,
         program_area, supervisor_id, opened_at, created_by, updated_by)
       VALUES ($1, $2, 'SVC-26-00190', 'open', 'rfs.service-case', 8, 'consolidated-services', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    await insertCard(agencyA);
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows each card only to its agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM casework.case_quick_person')).rowCount).toBe(0);
    await asTenant(agencyA);
    expect((await client.query('SELECT id FROM casework.case_quick_person')).rowCount).toBe(1);
  });

  it('refuses a card written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertCard(agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes (DM8)', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM casework.case_quick_person')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });

  it('captures changes in the row audit (increment 136)', async () => {
    const audited = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid
         JOIN pg_namespace n ON n.oid = k.relnamespace
        WHERE g.tgname = 'zz_row_audit' AND n.nspname = 'casework' AND k.relname = 'case_quick_person'`,
    );
    expect(Number(audited.rows[0]!.n)).toBe(1);
  });
});
