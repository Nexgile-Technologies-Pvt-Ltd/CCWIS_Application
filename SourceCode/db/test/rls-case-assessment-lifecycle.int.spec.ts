import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 201 (migration 0181): a service-case assessment with its routing, supervisor review,
 * copy link, attached documents and soft delete stays inside its agency; its supervisor signature is
 * not copied into the row audit; and both assessment tables accept only the five lifecycle statuses.
 * One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (service-case assessment lifecycle, increment 201)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const draftA = uuidv7();
  const copyA = uuidv7();
  const doc = uuidv7();

  const asTenant = (tenant: string | null) =>
    client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant ?? '']);
  const insertAssessment = (
    id: string,
    agencyId: string,
    status = 'draft',
    copiedFrom: string | null = null,
  ) =>
    client.query(
      `INSERT INTO casework.case_assessment (id, agency_id, case_id, template, form_response_id, status,
         routed_to, copied_from, document_ids, created_by, updated_by)
       VALUES ($1, $2, $3, 'sila', $4, $5, $6, $7, $8, $6, $6)`,
      [id, agencyId, caseA, uuidv7(), status, SYSTEM_USER, copiedFrom, [doc]],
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
       VALUES ($1, $2, 'SVC-26-20101', 'open', 'rfs.service-case', 8, 'in-home-services', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    await insertAssessment(draftA, agencyA);
    await insertAssessment(copyA, agencyA, 'completed', draftA);
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows the assessments, the copy link and the attached documents only to their agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM casework.case_assessment')).rowCount).toBe(0);
    await asTenant(agencyA);
    const rows = (
      await client.query(
        'SELECT id, status, copied_from, document_ids FROM casework.case_assessment ORDER BY status DESC',
      )
    ).rows;
    expect(rows).toEqual([
      { id: draftA, status: 'draft', copied_from: null, document_ids: [doc] },
      { id: copyA, status: 'completed', copied_from: draftA, document_ids: [doc] },
    ]);
  });

  it('refuses one written into another agency; another agency cannot review or delete one', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertAssessment(uuidv7(), agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
    await asTenant(agencyB);
    const review = await client.query(
      `UPDATE casework.case_assessment SET status = 'approved', reviewed_on = current_date, deleted_at = now()
       WHERE id = $1`,
      [draftA],
    );
    expect(review.rowCount).toBe(0);
  });

  it('accepts only the lifecycle statuses on both assessment tables', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT bad_status');
    await expect(
      client.query(`UPDATE casework.case_assessment SET status = 'accepted' WHERE id = $1`, [draftA]),
    ).rejects.toThrow(/case_assessment_status_check/);
    await client.query('ROLLBACK TO SAVEPOINT bad_status');
    await client.query('SAVEPOINT bad_cps_status');
    await expect(
      client.query(
        `INSERT INTO investigation.assessment (id, agency_id, investigation_id, type, form_response_id, status,
           created_by, updated_by) VALUES ($1, $2, $3, 'safe-c', $4, 'rejected', $5, $5)`,
        [uuidv7(), agencyA, uuidv7(), uuidv7(), SYSTEM_USER],
      ),
    ).rejects.toThrow(/assessment_status_check/);
    await client.query('ROLLBACK TO SAVEPOINT bad_cps_status');
  });

  it('keeps the supervisor signature out of the row audit', async () => {
    await asTenant(agencyA);
    await client.query(
      `UPDATE casework.case_assessment SET supervisor_signature = $2, reviewed_on = current_date WHERE id = $1`,
      [draftA, PNG],
    );
    const audit = await client.query(
      `SELECT after FROM audit.row_change WHERE row_id = $1 AND action = 'update' ORDER BY occurred_at DESC LIMIT 1`,
      [draftA],
    );
    expect(audit.rows[0]?.after).toMatchObject({ supervisor_signature: '***' });
  });
});
