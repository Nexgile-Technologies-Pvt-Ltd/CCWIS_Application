import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 236 (spec part B, B12; migration 0195): the plan a version belongs to (`series_id`) and
 * Restricted / UnRestricted (`restricted`) on `casework.service_plan` keep the table's tenant
 * isolation (ADR-007, DM1) and row audit (increment 136). One transaction, rolled back. Synthetic
 * data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security and audit (service plans B12)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const planA = uuidv7();
  const planB = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);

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
       VALUES ($1, $2, 'SYN-236-1', 'open', 'rfs.service-case', 1, 'in-home-services', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    // Two plans on one case: the first keyed by the case (as before 236), the second its own.
    for (const [id, no, series] of [
      [planA, 1, caseA],
      [planB, 2, planB],
    ] as const)
      await client.query(
        `INSERT INTO casework.service_plan (id, agency_id, case_id, version_no, status, workflow_version,
           name, start_on, end_on, series_id, created_by, updated_by)
         VALUES ($1, $2, $3, $4, 'draft', 2, 'SYN Family Service Plan', current_date, current_date + 180,
           $5, $6, $6)`,
        [id, agencyA, caseA, no, series, SYSTEM_USER],
      );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows the plans of a case only to its agency, unrestricted by default', async () => {
    await asTenant(agencyB);
    expect(
      (await client.query('SELECT series_id FROM casework.service_plan WHERE case_id = $1', [caseA]))
        .rowCount,
    ).toBe(0);
    const r = await client.query(`UPDATE casework.service_plan SET restricted = true WHERE id = $1`, [planB]);
    expect(r.rowCount).toBe(0);
    await asTenant(agencyA);
    const { rows } = await client.query(
      `SELECT id, series_id, restricted FROM casework.service_plan WHERE case_id = $1 ORDER BY version_no`,
      [caseA],
    );
    expect(rows).toEqual([
      { id: planA, series_id: caseA, restricted: false },
      { id: planB, series_id: planB, restricted: false },
    ]);
  });

  it('records Restricted in the row audit (increment 136)', async () => {
    await asTenant(agencyA);
    await client.query(`UPDATE casework.service_plan SET restricted = true WHERE id = $1`, [planB]);
    const { rows } = await client.query<{ before: Record<string, unknown>; after: Record<string, unknown> }>(
      `SELECT before, after FROM audit.row_change WHERE row_id = $1 AND action = 'update' ORDER BY seq`,
      [planB],
    );
    expect(rows.at(-1)?.before).toMatchObject({ restricted: false });
    expect(rows.at(-1)?.after).toMatchObject({ restricted: true });
  });
});
