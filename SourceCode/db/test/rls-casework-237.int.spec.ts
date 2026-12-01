import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 237 (OOH-39, OOH-41; migration 0188): the new visitation plan and service log columns
 * keep their tables' tenant isolation (ADR-007, DM1) and row audit (increment 136), and the database
 * keeps the service kind closed and an estimated end after its begin. One transaction, rolled back.
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security and audit (visitation plan and service log, 237)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const childA = uuidv7();
  const parentA = uuidv7();
  const providerA = uuidv7();
  const assignmentA = uuidv7();
  const visitA = uuidv7();
  const logA = uuidv7();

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
       VALUES ($1, $2, 'SVC-26-23701', 'open', 'rfs.service-case', 1, 'out-of-home', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    for (const [id, number, given] of [
      [childA, 'SYN-237-C1', 'Child'],
      [parentA, 'SYN-237-P1', 'Parent'],
    ] as const)
      await client.query(
        `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
         VALUES ($1, $2, $3, 'SYN', $4, $5, $5)`,
        [id, agencyA, number, given, SYSTEM_USER],
      );
    await client.query(
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES ($1, $2, 'SYN-PRV-237', 'SYN Counseling Center', 'residential', 'licensed', 0, $3, $3)`,
      [providerA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO person.program_assignment (id, agency_id, person_id, record_type, record_id, program_area,
         start_on, created_by, updated_by)
       VALUES ($1, $2, $3, 'casework.service-case', $4, 'out-of-home', current_date, $5, $5)`,
      [assignmentA, agencyA, childA, caseA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.visitation_plan (id, agency_id, case_id, child_person_id, established_on, person_ids,
         court_ordered, no_visits, conditions, conditions_explanation, frequency, duration, schedule_explanation,
         locations, child_transport, child_transport_explanation, parent_transport, parent_transport_explanation,
         details, created_by, updated_by)
       VALUES ($1, $2, $3, $4, current_date, ARRAY[$5]::uuid[], 'yes', false, 'supervised', 'SYN comment',
         'weekly', 'two-hours', 'SYN explain', ARRAY['agency-office'], 'agency', 'SYN child ride',
         'parent', 'SYN own car', 'SYN plan', $6, $6)`,
      [visitA, agencyA, caseA, childA, parentA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.service_log (id, agency_id, case_id, service, planned_start, person_ids, kind,
         provider_id, service_type, program_assignment_id, referred_on, frequency, duration, estimated_start,
         estimated_end, created_by, updated_by)
       VALUES ($1, $2, $3, 'Counseling', current_date, ARRAY[$4]::uuid[], 'vendor', $5, 'counseling', $6,
         current_date, 'Weekly', '1 hour', '2026-11-09T15:00:00Z', '2026-12-09T16:00:00Z', $7, $7)`,
      [logA, agencyA, caseA, childA, providerA, assignmentA, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows the new columns only to the case’s agency', async () => {
    await asTenant(agencyB);
    expect(
      (await client.query('SELECT court_ordered FROM casework.visitation_plan WHERE id = $1', [visitA]))
        .rowCount,
    ).toBe(0);
    expect((await client.query('SELECT kind FROM casework.service_log WHERE id = $1', [logA])).rowCount).toBe(
      0,
    );
    await asTenant(agencyA);
    const visit = await client.query(
      `SELECT person_ids, court_ordered, no_visits, conditions, duration, locations, child_transport, parent_transport,
              visitor, frequency
         FROM casework.visitation_plan WHERE id = $1`,
      [visitA],
    );
    expect(visit.rows[0]).toEqual({
      person_ids: [parentA],
      court_ordered: 'yes',
      no_visits: false,
      conditions: 'supervised',
      duration: 'two-hours',
      locations: ['agency-office'],
      child_transport: 'agency',
      parent_transport: 'parent',
      visitor: null,
      frequency: 'weekly',
    });
    const log = await client.query(
      `SELECT kind, provider_id, service_type, program_assignment_id, frequency, duration, end_reason
         FROM casework.service_log WHERE id = $1`,
      [logA],
    );
    expect(log.rows[0]).toEqual({
      kind: 'vendor',
      provider_id: providerA,
      service_type: 'counseling',
      program_assignment_id: assignmentA,
      frequency: 'Weekly',
      duration: '1 hour',
      end_reason: null,
    });
  });

  it('cannot change another agency’s rows or write into it', async () => {
    await asTenant(agencyB);
    expect(
      (await client.query(`UPDATE casework.visitation_plan SET no_visits = true WHERE id = $1`, [visitA]))
        .rowCount,
    ).toBe(0);
    expect(
      (await client.query(`UPDATE casework.service_log SET end_reason = 'other' WHERE id = $1`, [logA]))
        .rowCount,
    ).toBe(0);
    await refused(
      `INSERT INTO casework.service_log (id, agency_id, case_id, service, planned_start, kind, created_by, updated_by)
       VALUES ($1, $2, $3, 'SYN cross', current_date, 'agency', $4, $4)`,
      [uuidv7(), agencyA, caseA, SYSTEM_USER],
      /row-level security/,
    );
  });

  it('defaults older rows to agency kind and empty lists, and keeps kind and order closed', async () => {
    await asTenant(agencyA);
    const other = uuidv7();
    await client.query(
      `INSERT INTO casework.service_log (id, agency_id, case_id, service, planned_start, created_by, updated_by)
       VALUES ($1, $2, $3, 'SYN parenting group', current_date, $4, $4)`,
      [other, agencyA, caseA, SYSTEM_USER],
    );
    expect(
      (await client.query('SELECT kind, estimated_start FROM casework.service_log WHERE id = $1', [other]))
        .rows[0],
    ).toEqual({ kind: 'agency', estimated_start: null });
    const visit = uuidv7();
    await client.query(
      `INSERT INTO casework.visitation_plan (id, agency_id, case_id, child_person_id, visitor, frequency,
         established_on, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'SYN Parent', 'weekly', current_date, $5, $5)`,
      [visit, agencyA, caseA, childA, SYSTEM_USER],
    );
    expect(
      (
        await client.query(
          'SELECT person_ids, locations, no_visits FROM casework.visitation_plan WHERE id = $1',
          [visit],
        )
      ).rows[0],
    ).toEqual({ person_ids: [], locations: [], no_visits: false });
    await refused(`UPDATE casework.service_log SET kind = 'paid' WHERE id = $1`, [logA], /service_log_kind/);
    await refused(
      `UPDATE casework.service_log SET estimated_end = estimated_start WHERE id = $1`,
      [logA],
      /service_log_estimated_order/,
    );
  });

  it('records changes of the new columns in the row audit (increment 136)', async () => {
    await asTenant(agencyA);
    await client.query(`UPDATE casework.service_log SET end_reason = 'completed' WHERE id = $1`, [logA]);
    await client.query(
      `UPDATE casework.visitation_plan SET no_visits = true, frequency = null WHERE id = $1`,
      [visitA],
    );
    const changes = async (id: string) =>
      (
        await client.query<{ before: Record<string, unknown>; after: Record<string, unknown> }>(
          `SELECT before, after FROM audit.row_change WHERE row_id = $1 AND action = 'update' ORDER BY seq`,
          [id],
        )
      ).rows.at(-1);
    expect(await changes(logA)).toEqual({ before: { end_reason: null }, after: { end_reason: 'completed' } });
    expect(await changes(visitA)).toEqual({
      before: { no_visits: false, frequency: 'weekly' },
      after: { no_visits: true, frequency: null },
    });
  });
});
