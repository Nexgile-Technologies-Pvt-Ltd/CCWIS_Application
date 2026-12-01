import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 147 (migration 0144): a CPS assessment draft with its covered children, routing,
 * supervisor review and soft delete stays inside its agency, and its supervisor signature is not
 * copied into the row audit. One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (investigation assessment lifecycle)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const draftA = uuidv7();
  const childA = uuidv7();
  const childB = uuidv7();

  const asTenant = (tenant: string | null) =>
    client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant ?? '']);
  const insertAssessment = (id: string, agencyId: string) =>
    client.query(
      `INSERT INTO investigation.assessment (id, agency_id, investigation_id, type, form_response_id, status,
         child_person_ids, routed_to, created_by, updated_by)
       VALUES ($1, $2, $3, 'safe-c', $4, 'draft', $5, $6, $6, $6)`,
      [id, agencyId, caseA, uuidv7(), [childA, childB], SYSTEM_USER],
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
      [childA, 'SYN-RLS-147A'],
      [childB, 'SYN-RLS-147B'],
    ] as const)
      await client.query(
        `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
         VALUES ($1, $2, $3, 'SYN', 'Child', $4, $4)`,
        [id, agencyA, n, SYSTEM_USER],
      );
    await client.query(
      `INSERT INTO investigation.investigation (id, agency_id, case_number, report_id, status, workflow_key, workflow_version,
         pathway, worker_id, supervisor_id, started_at, created_by, updated_by)
       VALUES ($1, $2, 'CPS-26-14701', $3, 'open', 'cps-ir.investigation', 1, 'ir', $4, $4, now(), $4, $4)`,
      [caseA, agencyA, uuidv7(), SYSTEM_USER],
    );
    await insertAssessment(draftA, agencyA);
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows a draft and its covered children only to its agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM investigation.assessment')).rowCount).toBe(0);
    await asTenant(agencyA);
    const rows = (await client.query('SELECT child_person_ids, status FROM investigation.assessment')).rows;
    expect(rows).toEqual([{ child_person_ids: [childA, childB], status: 'draft' }]);
  });

  it('refuses a draft written into another agency, and another agency cannot review or delete one', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertAssessment(uuidv7(), agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
    await asTenant(agencyB);
    const review = await client.query(
      `UPDATE investigation.assessment SET status = 'approved', reviewed_on = current_date, deleted_at = now()
       WHERE id = $1`,
      [draftA],
    );
    expect(review.rowCount).toBe(0);
  });

  it('keeps the supervisor signature out of the row audit', async () => {
    await asTenant(agencyA);
    await client.query(
      `UPDATE investigation.assessment SET supervisor_signature = $2, reviewed_on = current_date WHERE id = $1`,
      [draftA, PNG],
    );
    const audit = await client.query(
      `SELECT after FROM audit.row_change WHERE row_id = $1 AND action = 'update' ORDER BY occurred_at DESC LIMIT 1`,
      [draftA],
    );
    expect(audit.rows[0]?.after).toMatchObject({ supervisor_signature: '***' });
  });
});
