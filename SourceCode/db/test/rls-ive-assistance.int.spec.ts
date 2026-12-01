import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for the IV-E adoption and guardianship assistance determinations (increment 171;
 * ADR-007, DM1): visible only to their agency, never written into another agency, never
 * hard-deleted. One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (IV-E assistance determinations)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const childA = uuidv7();
  const rowA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const insertRow = (id: string, agencyId: string, kind = 'aca') =>
    client.query(
      `INSERT INTO eligibility.assistance_determination (id, agency_id, case_id, child_person_id, program, kind,
         status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'adoption', $5, 'to-be-assigned', 1, $6, $6)`,
      [id, agencyId, caseA, childA, kind, SYSTEM_USER],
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
       VALUES ($1, $2, 'SYN-P-171', 'SYN Child', 'SYN Family', $3, $3)`,
      [childA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.service_case (id, agency_id, case_number, status, workflow_key, workflow_version,
         program_area, supervisor_id, opened_at, created_by, updated_by)
       VALUES ($1, $2, 'SVC-26-00171', 'open', 'rfs.service-case', 1, 'child-protection', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    await insertRow(rowA, agencyA);
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows an assistance determination only to its agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM eligibility.assistance_determination')).rowCount).toBe(0);
    await asTenant(agencyA);
    expect(
      (await client.query('SELECT id FROM eligibility.assistance_determination')).rows.map((r) => r.id),
    ).toEqual([rowA]);
  });

  it('refuses a determination written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertRow(uuidv7(), agencyB, 'initial')).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('never hard-deletes a determination', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT no_delete');
    await expect(client.query('DELETE FROM eligibility.assistance_determination')).rejects.toThrow(
      /permission denied/,
    );
    await client.query('ROLLBACK TO SAVEPOINT no_delete');
  });
});
