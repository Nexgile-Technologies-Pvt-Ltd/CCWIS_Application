import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 229 (spec part B, B7): casework.health_passport is visible only to its agency, never
 * written into another agency, never hard-deleted, checked, and captured by the row audit. One
 * transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (casework.health_passport, increment 229)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const child = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const insertPassport = (
    id: string,
    agencyId: string,
    provided = 'yes',
    subjectType = 'casework.placement',
  ) =>
    client.query(
      `INSERT INTO casework.health_passport (id, agency_id, case_id, child_person_id, subject_type, subject_id,
         provided, provided_on, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, current_date, $8, $8)`,
      [id, agencyId, caseA, child, subjectType, uuidv7(), provided, SYSTEM_USER],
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
       VALUES ($1, $2, 'SVC-26-22901', 'open', 'rfs.service-case', 1, 'child-protection', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
       VALUES ($1, $2, 'SYN-P-229', 'SYN Child', 'SYN Family', $3, $3)`,
      [child, agencyA, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows a passport answer only to its agency and refuses cross-agency writes and deletes', async () => {
    const id = uuidv7();
    await asTenant(agencyA);
    await insertPassport(id, agencyA);
    expect((await client.query('SELECT id FROM casework.health_passport WHERE id = $1', [id])).rowCount).toBe(
      1,
    );
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM casework.health_passport')).rowCount).toBe(0);
    const write = await client.query(`UPDATE casework.health_passport SET provided = 'no' WHERE id = $1`, [
      id,
    ]);
    expect(write.rowCount).toBe(0);
    await client.query('SAVEPOINT hp_cross');
    await expect(insertPassport(uuidv7(), agencyA)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT hp_cross');
    await asTenant(agencyA);
    await client.query('SAVEPOINT hp_delete');
    await expect(client.query('DELETE FROM casework.health_passport WHERE id = $1', [id])).rejects.toThrow(
      /permission denied/,
    );
    await client.query('ROLLBACK TO SAVEPOINT hp_delete');
  });

  it('refuses an unknown answer or subject type', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hp_provided');
    await expect(insertPassport(uuidv7(), agencyA, 'maybe')).rejects.toThrow(
      /health_passport_provided_check/,
    );
    await client.query('ROLLBACK TO SAVEPOINT hp_provided');
    await client.query('SAVEPOINT hp_subject');
    await expect(insertPassport(uuidv7(), agencyA, 'yes', 'casework.removal')).rejects.toThrow(
      /health_passport_subject_type_check/,
    );
    await client.query('ROLLBACK TO SAVEPOINT hp_subject');
  });

  it('records an answer in the row audit (increment 136)', async () => {
    const id = uuidv7();
    await asTenant(agencyA);
    await insertPassport(id, agencyA, 'no');
    const { rows } = await client.query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit.row_change WHERE row_id = $1 AND action = 'insert'`,
      [id],
    );
    expect(rows[0]?.after).toMatchObject({ provided: 'no', subject_type: 'casework.placement' });
  });
});
