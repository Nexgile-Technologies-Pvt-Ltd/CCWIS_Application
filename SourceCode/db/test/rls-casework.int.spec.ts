import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for the casework schema (ADR-007, DM1): a service case and its plan are visible
 * only to their agency, cannot be written into another agency and cannot be hard-deleted. One
 * transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (casework schema)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const planA = uuidv7();
  const childA = uuidv7();

  const asTenant = (tenant: string | null) =>
    client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant ?? '']);
  const insertCase = (id: string, agencyId: string, number: string) =>
    client.query(
      `INSERT INTO casework.service_case (id, agency_id, case_number, status, workflow_key, workflow_version,
         program_area, supervisor_id, opened_at, created_by, updated_by)
       VALUES ($1, $2, $3, 'to-be-assigned', 'rfs.service-case', 1, 'in-home-services', $4, now(), $4, $4)`,
      [id, agencyId, number, SYSTEM_USER],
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
    await insertCase(caseA, agencyA, 'SVC-26-00001');
    await client.query(
      `INSERT INTO casework.service_plan (id, agency_id, case_id, version_no, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, 1, 'draft', 1, $4, $4)`,
      [planA, agencyA, caseA, SYSTEM_USER],
    );
    // Increment 92: per-child candidacy under the plan.
    await client.query(
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
       VALUES ($1, $2, 'SYN-RLS-C1', 'SYN', 'Child', $3, $3)`,
      [childA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.plan_candidacy (id, agency_id, case_id, plan_id, child_person_id, track, candidate,
         determined_on, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, 'prevention', true, current_date, $6, $6)`,
      [uuidv7(), agencyA, caseA, planA, childA, SYSTEM_USER],
    );
    // Increment 93: the service agreement and a service log.
    await client.query(
      `INSERT INTO casework.service_agreement (id, agency_id, case_id, agreement_on, reason, status, created_by, updated_by)
       VALUES ($1, $2, $3, current_date, 'SYN reason', 'draft', $4, $4)`,
      [uuidv7(), agencyA, caseA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.service_log (id, agency_id, case_id, service, planned_start, created_by, updated_by)
       VALUES ($1, $2, $3, 'SYN parenting group', current_date, $4, $4)`,
      [uuidv7(), agencyA, caseA, SYSTEM_USER],
    );
    // Increment 95: a plan signature and a visitation plan.
    await client.query(
      `INSERT INTO casework.plan_signature (id, agency_id, case_id, plan_id, signer_type, name, signed_on, method,
         created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'parent', 'SYN Parent', current_date, 'refused', $5, $5)`,
      [uuidv7(), agencyA, caseA, planA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.visitation_plan (id, agency_id, case_id, child_person_id, visitor, frequency,
         established_on, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'SYN Parent', 'weekly', current_date, $5, $5)`,
      [uuidv7(), agencyA, caseA, childA, SYSTEM_USER],
    );
    // Increment 96: an assessment on the service case.
    await client.query(
      `INSERT INTO casework.case_assessment (id, agency_id, case_id, template, form_response_id, status, created_by, updated_by)
       VALUES ($1, $2, $3, 'mfira', $4, 'submitted', $5, $5)`,
      [uuidv7(), agencyA, caseA, uuidv7(), SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows a service case and its plan only to their agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM casework.service_case')).rowCount).toBe(0);
    expect((await client.query('SELECT id FROM casework.service_plan')).rowCount).toBe(0);
    expect((await client.query('SELECT id FROM casework.plan_candidacy')).rowCount).toBe(0);
    expect((await client.query('SELECT id FROM casework.service_agreement')).rowCount).toBe(0);
    expect((await client.query('SELECT id FROM casework.service_log')).rowCount).toBe(0);
    expect((await client.query('SELECT id FROM casework.plan_signature')).rowCount).toBe(0);
    expect((await client.query('SELECT id FROM casework.visitation_plan')).rowCount).toBe(0);
    expect((await client.query('SELECT id FROM casework.case_assessment')).rowCount).toBe(0);
    await asTenant(agencyA);
    expect((await client.query('SELECT id FROM casework.plan_candidacy')).rowCount).toBe(1);
    expect((await client.query('SELECT id FROM casework.service_case')).rows.map((r) => r.id)).toEqual([
      caseA,
    ]);
  });

  it('refuses a service case written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertCase(uuidv7(), agencyB, 'SVC-26-00002')).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes of plans (DM8 soft delete)', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM casework.service_plan')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });
});
