import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 172: tenant isolation for the appeal per allegation and its stages (ADR-007, DM1):
 * visible only to the agency, never written into another agency, never hard-deleted, and every
 * change captured by the row audit. One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (appeals per allegation)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const appealA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const insertAppeal = (id: string, agencyId: string) =>
    client.query(
      `INSERT INTO investigation.allegation_appeal (id, agency_id, investigation_id, allegation_id,
         investigation_finding, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'indicated', $5, $5)`,
      [id, agencyId, caseA, uuidv7(), SYSTEM_USER],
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
      `INSERT INTO investigation.investigation (id, agency_id, case_number, report_id, status, workflow_key,
         workflow_version, pathway, worker_id, supervisor_id, started_at, created_by, updated_by)
       VALUES ($1, $2, 'SYN-IR-172', $3, 'completed', 'cps-ir.investigation', 3, 'ir', $4, $4, now(), $4, $4)`,
      [caseA, agencyA, uuidv7(), SYSTEM_USER],
    );
    await insertAppeal(appealA, agencyA);
    await client.query(
      `INSERT INTO investigation.appeal_stage (id, agency_id, investigation_id, allegation_appeal_id, stage,
         form_response_id, decision, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'administrative-hearing', $5, 'unsubstantiated', $6, $6)`,
      [uuidv7(), agencyA, caseA, appealA, uuidv7(), SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows appeals and stages only to their agency', async () => {
    await asTenant(agencyB);
    for (const table of ['investigation.allegation_appeal', 'investigation.appeal_stage'])
      expect((await client.query(`SELECT id FROM ${table}`)).rowCount).toBe(0);
    await asTenant(agencyA);
    expect(
      (await client.query('SELECT id FROM investigation.allegation_appeal')).rows.map((r) => r.id),
    ).toEqual([appealA]);
    expect((await client.query('SELECT id FROM investigation.appeal_stage')).rowCount).toBe(1);
  });

  it('refuses an appeal written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertAppeal(uuidv7(), agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes (DM8)', async () => {
    await asTenant(agencyA);
    for (const table of ['investigation.appeal_stage', 'investigation.allegation_appeal']) {
      await client.query('SAVEPOINT hard_delete');
      await expect(client.query(`DELETE FROM ${table}`)).rejects.toThrow(/permission denied/);
      await client.query('ROLLBACK TO SAVEPOINT hard_delete');
    }
  });

  it('records every change in the row audit', async () => {
    await asTenant(agencyA);
    await client.query(`SELECT set_config('app.user_id', $1, true)`, [SYSTEM_USER]);
    await client.query(
      `UPDATE investigation.allegation_appeal SET appealed_finding = 'unsubstantiated' WHERE id = $1`,
      [appealA],
    );
    const rows = await client.query<{ action: string }>(
      'SELECT action FROM audit.row_change WHERE row_id = $1 ORDER BY seq',
      [appealA],
    );
    expect(rows.rows.map((r) => r.action)).toEqual(['insert', 'update']);
  });
});
