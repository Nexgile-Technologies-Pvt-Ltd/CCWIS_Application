import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for the MIFPA court records (increment 179; ADR-007, DM1): visible only to their
 * agency, never written into another agency, never hard-deleted, captured in the row audit. One
 * transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

const TABLES = [
  'active_effort_period',
  'active_effort',
  'placement_preference',
  'expert_witness',
  'emergency_proceeding',
  'transfer_review',
  'voluntary_consent',
];

describe.skipIf(!url)('row-level security (ICWA MIFPA court records)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const childA = uuidv7();
  const parentA = uuidv7();
  const transferA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const insertEffort = (agencyId: string) =>
    client.query(
      `INSERT INTO icwa.active_effort (id, agency_id, child_person_id, case_id, effort_on, element, description, created_by, updated_by)
       VALUES ($1, $2, $3, $4, current_date, 'tribal-guidance', 'SYN effort', $5, $5)`,
      [uuidv7(), agencyId, childA, caseA, SYSTEM_USER],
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
       VALUES ($1, $2, 'SVC-26-00179', 'open', 'cps.service-case', 1, 'child-protection', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    for (const [id, given, number] of [
      [childA, 'SYN Child', 'SYN-P-179-1'],
      [parentA, 'SYN Parent', 'SYN-P-179-2'],
    ] as const)
      await client.query(
        `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
         VALUES ($1, $2, $3, $4, 'SYN Family', $5, $5)`,
        [id, agencyA, number, given, SYSTEM_USER],
      );
    const common = [agencyA, childA, caseA, SYSTEM_USER];
    await client.query(
      `INSERT INTO icwa.active_effort_period (id, agency_id, child_person_id, case_id, period_from, period_to, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, current_date - 30, current_date, 'open', $5, $5)`,
      [uuidv7(), ...common],
    );
    await insertEffort(agencyA);
    await client.query(
      `INSERT INTO icwa.placement_preference (id, agency_id, child_person_id, case_id, placed_on, proceeding, order_source, category, rank, deviation, created_by, updated_by)
       VALUES ($1, $2, $3, $4, current_date, 'temporary', 'state', 'extended-family', 2, false, $5, $5)`,
      [uuidv7(), ...common],
    );
    await client.query(
      `INSERT INTO icwa.expert_witness (id, agency_id, child_person_id, case_id, full_name, qualification, proceeding, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'SYN Expert', 'tribe-designated', 'placement', $5, $5)`,
      [uuidv7(), ...common],
    );
    await client.query(
      `INSERT INTO icwa.emergency_proceeding (id, agency_id, child_person_id, case_id, removed_at, hearing_due_at, ends_by, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, now(), now() + interval '3 days', current_date + 30, 'active', $5, $5)`,
      [uuidv7(), ...common],
    );
    await client.query(
      `INSERT INTO icwa.jurisdiction_transfer (id, agency_id, case_id, child_person_id, tribe, requested_by, requested_on, status, ordered_on, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'syn-tribe-a', 'tribe', current_date, 'pending', current_date, $5, $5)`,
      [transferA, agencyA, caseA, childA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO icwa.transfer_review (id, agency_id, child_person_id, case_id, transfer_id, due_on, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, current_date + 90, 'due', $6, $6)`,
      [uuidv7(), agencyA, childA, caseA, transferA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO icwa.voluntary_consent (id, agency_id, child_person_id, case_id, consenting_person_id, consent_by, consent_type,
         consent_on, judge, court, explained_in, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, 'parent', 'foster-care', current_date, 'SYN Judge', 'SYN Court', 'english', 'executed', $6, $6)`,
      [uuidv7(), agencyA, childA, caseA, parentA, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows each record only to its agency', async () => {
    await asTenant(agencyB);
    for (const table of TABLES) expect((await client.query(`SELECT id FROM icwa.${table}`)).rowCount).toBe(0);
    await asTenant(agencyA);
    for (const table of TABLES) expect((await client.query(`SELECT id FROM icwa.${table}`)).rowCount).toBe(1);
  });

  it('refuses a record written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertEffort(agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes (DM8)', async () => {
    await asTenant(agencyA);
    for (const table of TABLES) {
      await client.query('SAVEPOINT hard_delete');
      await expect(client.query(`DELETE FROM icwa.${table}`)).rejects.toThrow(/permission denied/);
      await client.query('ROLLBACK TO SAVEPOINT hard_delete');
    }
  });

  it('captures changes in the row audit (increment 136)', async () => {
    const audited = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid
         JOIN pg_namespace n ON n.oid = k.relnamespace
        WHERE g.tgname = 'zz_row_audit' AND n.nspname = 'icwa' AND k.relname = ANY($1)`,
      [TABLES],
    );
    expect(Number(audited.rows[0]!.n)).toBe(TABLES.length);
  });
});
