import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for the NYTD file tables (increment 159; ADR-007, DM1): visible only to their
 * agency, never written into another agency, never hard-deleted. One transaction, rolled back.
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (NYTD file tables)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const youthA = uuidv7();
  const runA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const insertRun = (id: string, agencyId: string) =>
    client.query(
      `INSERT INTO reporting.nytd_run (id, agency_id, period_start, period_end, due_on, status, workflow_version,
         population_counts, element_summary, participation, meets_standard, rules_ref, created_by, updated_by)
       VALUES ($1, $2, '2026-04-01', '2026-09-30', '2026-11-14', 'generated', 1, '{}', '[]', '[]', true, 'SYN', $3, $3)`,
      [id, agencyId, SYSTEM_USER],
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
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
       VALUES ($1, $2, 'SYN-P-159', 'SYN Youth', 'SYN Family', $3, $3)`,
      [youthA, agencyA, SYSTEM_USER],
    );
    await insertRun(runA, agencyA);
    await client.query(
      `INSERT INTO reporting.nytd_record (id, agency_id, run_id, person_id, record_number, populations, elements, errors, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'SYN-NYTD-1', '{served}', '{}', '[]', $5, $5)`,
      [uuidv7(), agencyA, runA, youthA, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows NYTD runs and records only to their agency', async () => {
    await asTenant(agencyB);
    for (const table of ['reporting.nytd_run', 'reporting.nytd_record'])
      expect((await client.query(`SELECT id FROM ${table}`)).rowCount).toBe(0);
    await asTenant(agencyA);
    expect((await client.query('SELECT id FROM reporting.nytd_run')).rows.map((r) => r.id)).toEqual([runA]);
    expect((await client.query('SELECT id FROM reporting.nytd_record')).rowCount).toBe(1);
  });

  it('refuses a run written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertRun(uuidv7(), agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes (DM8)', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM reporting.nytd_record')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });

  it('captures changes in the row audit (increment 136)', async () => {
    await asTenant(agencyA);
    const audited = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid
         JOIN pg_namespace n ON n.oid = k.relnamespace
        WHERE g.tgname = 'zz_row_audit' AND n.nspname = 'reporting' AND k.relname IN ('nytd_run', 'nytd_record')`,
    );
    expect(Number(audited.rows[0]!.n)).toBe(2);
  });
});
