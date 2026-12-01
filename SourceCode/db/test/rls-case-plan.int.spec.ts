import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation and row audit for the case plan (increment 239, migration 0190; ADR-007, DM1):
 * a version is visible only to its agency, never written into another agency, never hard-deleted,
 * keeps its status within the workflow's states and is captured in the row audit. One
 * transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security and audit (case plan)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const child = uuidv7();
  const planA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const refused = async (sql: string, params: unknown[], pattern: RegExp) => {
    await client.query('SAVEPOINT s');
    await expect(client.query(sql, params)).rejects.toThrow(pattern);
    await client.query('ROLLBACK TO SAVEPOINT s');
  };
  const insertPlan = (id: string, agencyId: string, versionNo: number, status = 'draft') =>
    client.query(
      `INSERT INTO casework.case_plan (id, agency_id, case_id, child_person_id, version_no, time_frame,
         period_from, period_to, status, workflow_version, answers, snapshot, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, '0-60-days', current_date, current_date + 60, $6, 1,
         '{"q7":"SYN court mandates"}', '{"socialHistory":{}}', $7, $7)`,
      [id, agencyId, caseA, child, versionNo, status, SYSTEM_USER],
    );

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
      `INSERT INTO casework.service_case (id, agency_id, case_number, status, workflow_key, workflow_version,
         program_area, supervisor_id, opened_at, created_by, updated_by)
       VALUES ($1, $2, 'SYN-239-1', 'open', 'rfs.service-case', 1, 'out-of-home', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
       VALUES ($1, $2, 'SYN-239-C', 'SYN', 'Child', $3, $3)`,
      [child, agencyA, SYSTEM_USER],
    );
    await insertPlan(planA, agencyA, 1);
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows a version only to its agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM casework.case_plan')).rowCount).toBe(0);
    await asTenant(agencyA);
    const rows = await client.query('SELECT answers, status FROM casework.case_plan WHERE id = $1', [planA]);
    expect(rows.rows[0]).toMatchObject({ answers: { q7: 'SYN court mandates' }, status: 'draft' });
  });

  it('refuses a version written into another agency, and an update from another agency', async () => {
    await asTenant(agencyA);
    await refused(
      `INSERT INTO casework.case_plan (id, agency_id, case_id, child_person_id, version_no, time_frame, status,
         workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 9, '0-60-days', 'draft', 1, $5, $5)`,
      [uuidv7(), agencyB, caseA, child, SYSTEM_USER],
      /row-level security/,
    );
    await asTenant(agencyB);
    const changed = await client.query(`UPDATE casework.case_plan SET status = 'approved' WHERE id = $1`, [
      planA,
    ]);
    expect(changed.rowCount).toBe(0);
  });

  it('keeps one row per child and version number, and only the workflow states', async () => {
    await asTenant(agencyA);
    await refused(
      `INSERT INTO casework.case_plan (id, agency_id, case_id, child_person_id, version_no, time_frame, status,
         workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 1, '0-60-days', 'draft', 1, $5, $5)`,
      [uuidv7(), agencyA, caseA, child, SYSTEM_USER],
      /case_plan_child_version/,
    );
    await refused(
      `UPDATE casework.case_plan SET status = 'finished' WHERE id = $1`,
      [planA],
      /case_plan_status_check/,
    );
  });

  it('does not allow hard deletes (DM8)', async () => {
    await asTenant(agencyA);
    await refused('DELETE FROM casework.case_plan', [], /permission denied/);
  });

  it('captures changes in the row audit (increment 136)', async () => {
    await asTenant(agencyA);
    await client.query(
      `UPDATE casework.case_plan SET status = 'submitted', version = version + 1 WHERE id = $1`,
      [planA],
    );
    const audited = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid
         JOIN pg_namespace n ON n.oid = k.relnamespace
        WHERE g.tgname = 'zz_row_audit' AND n.nspname = 'casework' AND k.relname = 'case_plan'`,
    );
    expect(Number(audited.rows[0]!.n)).toBe(1);
  });
});
