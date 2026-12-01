import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 235 (spec part B, B10; migration 0194): Parent 1 and Parent 2 on
 * `casework.permanency_plan` and the supervisor step on `casework.permanency_review` keep the
 * tables' tenant isolation (ADR-007, DM1) and row audit (increment 136); the database refuses an
 * unknown review status. One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security and audit (permanency plan B10)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const child = uuidv7();
  const parent1 = uuidv7();
  const planA = uuidv7();
  const reviewA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const refused = async (sql: string, params: unknown[], pattern: RegExp) => {
    await client.query('SAVEPOINT s');
    await expect(client.query(sql, params)).rejects.toThrow(pattern);
    await client.query('ROLLBACK TO SAVEPOINT s');
  };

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
       VALUES ($1, $2, 'SYN-235-1', 'open', 'rfs.service-case', 1, 'out-of-home', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    for (const [id, no, given] of [
      [child, 'SYN-235-C', 'Child'],
      [parent1, 'SYN-235-P', 'Parent'],
    ] as const)
      await client.query(
        `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
         VALUES ($1, $2, $3, 'SYN', $4, $5, $5)`,
        [id, agencyA, no, given, SYSTEM_USER],
      );
    await client.query(
      `INSERT INTO casework.permanency_plan (id, agency_id, case_id, child_person_id, version_no, status,
         workflow_version, primary_goal, concurrent_goal, goal_set_on, parent1_person_id, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 1, 'approved', 2, 'reunification', 'adoption', current_date, $5, $6, $6)`,
      [planA, agencyA, caseA, child, parent1, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.permanency_review (id, agency_id, case_id, plan_id, reviewed_on, remains_appropriate,
         progress, status, workflow_version, submitted_by, created_by, updated_by)
       VALUES ($1, $2, $3, $4, current_date, true, 'SYN progress', 'submitted', 1, $5, $5, $5)`,
      [reviewA, agencyA, caseA, planA, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows the parents and the review step only to the case’s agency', async () => {
    await asTenant(agencyB);
    expect(
      (await client.query('SELECT parent1_person_id FROM casework.permanency_plan WHERE id = $1', [planA]))
        .rowCount,
    ).toBe(0);
    expect(
      (await client.query('SELECT status FROM casework.permanency_review WHERE id = $1', [reviewA])).rowCount,
    ).toBe(0);
    const r = await client.query(`UPDATE casework.permanency_review SET status = 'approved' WHERE id = $1`, [
      reviewA,
    ]);
    expect(r.rowCount).toBe(0);
    await asTenant(agencyA);
    const { rows } = await client.query(
      `SELECT p.parent1_person_id, p.parent2_person_id, r.status, r.decided_by
         FROM casework.permanency_plan p JOIN casework.permanency_review r ON r.plan_id = p.id
        WHERE p.id = $1`,
      [planA],
    );
    expect(rows).toEqual([
      { parent1_person_id: parent1, parent2_person_id: null, status: 'submitted', decided_by: null },
    ]);
  });

  it('defaults a review to recorded and refuses an unknown status', async () => {
    await asTenant(agencyA);
    const other = uuidv7();
    await client.query(
      `INSERT INTO casework.permanency_review (id, agency_id, case_id, plan_id, reviewed_on, remains_appropriate,
         progress, created_by, updated_by)
       VALUES ($1, $2, $3, $4, current_date, false, 'SYN earlier review', $5, $5)`,
      [other, agencyA, caseA, planA, SYSTEM_USER],
    );
    const { rows } = await client.query('SELECT status FROM casework.permanency_review WHERE id = $1', [
      other,
    ]);
    expect(rows[0]).toEqual({ status: 'recorded' });
    await refused(
      `UPDATE casework.permanency_review SET status = 'maybe' WHERE id = $1`,
      [other],
      /permanency_review_status_check/,
    );
  });

  it('records the supervisor’s decision in the row audit (increment 136)', async () => {
    await asTenant(agencyA);
    await client.query(
      `UPDATE casework.permanency_review SET status = 'approved', decided_by = $2, decided_at = now(),
         decision_note = 'SYN approved'
        WHERE id = $1`,
      [reviewA, SYSTEM_USER],
    );
    const { rows } = await client.query<{ before: Record<string, unknown>; after: Record<string, unknown> }>(
      `SELECT before, after FROM audit.row_change WHERE row_id = $1 AND action = 'update' ORDER BY seq`,
      [reviewA],
    );
    expect(rows.at(-1)?.before).toMatchObject({ status: 'submitted', decided_by: null });
    expect(rows.at(-1)?.after).toMatchObject({
      status: 'approved',
      decided_by: SYSTEM_USER,
      decision_note: 'SYN approved',
    });
  });
});
