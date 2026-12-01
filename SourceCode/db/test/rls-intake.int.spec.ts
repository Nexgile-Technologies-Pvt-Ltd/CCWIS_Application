import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for the intake extras (increment 98; comments, increment 126; ADR-007, DM1) and the investigation finding
 * notices (increment 101): quick persons, intake contacts and notices are visible only to their agency, cannot be written into another agency and cannot be
 * hard-deleted. One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (intake quick persons, contacts; finding notices)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const reportA = uuidv7();
  const caseA = uuidv7();

  const asTenant = (tenant: string | null) =>
    client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant ?? '']);
  const insertQuick = (agencyId: string) =>
    client.query(
      `INSERT INTO intake.quick_person (id, agency_id, report_id, given_name, family_name, roles, created_by, updated_by)
       VALUES ($1, $2, $3, 'SYN', 'Quick', ARRAY['other'], $4, $4)`,
      [uuidv7(), agencyId, reportA, SYSTEM_USER],
    );

  const insertComment = (agencyId: string) =>
    client.query(
      `INSERT INTO intake.intake_comment (id, agency_id, report_id, body, created_by, updated_by)
       VALUES ($1, $2, $3, 'SYN comment', $4, $4)`,
      [uuidv7(), agencyId, reportA, SYSTEM_USER],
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
      `INSERT INTO intake.report (id, agency_id, report_number, status, workflow_key, workflow_version, received_at,
         channel, screener_id, created_by, updated_by)
       VALUES ($1, $2, 'IR-26-00001', 'draft', 'cps-ir.report', 1, now(), 'phone', $3, $3, $3)`,
      [reportA, agencyA, SYSTEM_USER],
    );
    await insertQuick(agencyA);
    await client.query(
      `INSERT INTO intake.intake_contact (id, agency_id, report_id, occurred_at, type, method, contact_name, summary,
         created_by, updated_by)
       VALUES ($1, $2, $3, now(), 'reporter-callback', 'phone', 'SYN Reporter', 'SYN summary', $4, $4)`,
      [uuidv7(), agencyA, reportA, SYSTEM_USER],
    );
    // Increment 126: an intake comment.
    await insertComment(agencyA);
    // Increment 101: a finding notice on an investigation.
    await client.query(
      `INSERT INTO investigation.investigation (id, agency_id, case_number, report_id, status, workflow_key, workflow_version,
         pathway, worker_id, supervisor_id, started_at, created_by, updated_by)
       VALUES ($1, $2, 'CPS-26-00001', $3, 'completed', 'cps-ir.investigation', 1, 'ir', $4, $4, now(), $4, $4)`,
      [caseA, agencyA, reportA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO investigation.finding_notice (id, agency_id, investigation_id, recipient_type, recipient_name, template,
         title, body, prepared_at, created_by, updated_by)
       VALUES ($1, $2, $3, 'mandated-reporter', 'SYN Reporter', 'reporter-closed', 'SYN', 'SYN', now(), $4, $4)`,
      [uuidv7(), agencyA, caseA, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows quick persons and intake contacts only to their agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM intake.quick_person')).rowCount).toBe(0);
    expect((await client.query('SELECT id FROM intake.intake_contact')).rowCount).toBe(0);
    expect((await client.query('SELECT id FROM intake.intake_comment')).rowCount).toBe(0);
    expect((await client.query('SELECT id FROM investigation.finding_notice')).rowCount).toBe(0);
    await asTenant(agencyA);
    expect((await client.query('SELECT id FROM investigation.finding_notice')).rowCount).toBe(1);
    expect((await client.query('SELECT id FROM intake.quick_person')).rowCount).toBe(1);
    expect((await client.query('SELECT id FROM intake.intake_contact')).rowCount).toBe(1);
    expect((await client.query('SELECT id FROM intake.intake_comment')).rowCount).toBe(1);
  });

  it('refuses a quick person written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertQuick(agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertComment(agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes (DM8 soft delete)', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM intake.intake_contact')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM intake.intake_comment')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });
});
