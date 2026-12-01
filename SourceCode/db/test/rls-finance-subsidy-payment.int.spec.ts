import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation, checks, the once-a-month rule and row audit of subsidy payment lines (increment
 * 273, migration 0204; ADR-007, ADR-014, DM1, DM8). One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security and audit (subsidy payments, increment 273)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const child = uuidv7();
  const provider = uuidv7();
  const agreementA = uuidv7();
  const rateA = uuidv7();
  const runA = uuidv7();
  const lineA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const refused = async (sql: string, params: unknown[], pattern: RegExp) => {
    await client.query('SAVEPOINT s');
    await expect(client.query(sql, params)).rejects.toThrow(pattern);
    await client.query('ROLLBACK TO SAVEPOINT s');
  };
  const insertLine = (id: string, agencyId: string, status = 'draft', amount = 55000, days = 31) =>
    client.query(
      `INSERT INTO finance.subsidy_payment (id, agency_id, run_id, agreement_id, rate_period_id, case_id,
         child_person_id, program, provider_ref_id, period_month, service_from, service_to, days, monthly_cents,
         daily_rate_cents, amount_cents, funding_source, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'guardianship', $8, '2025-03-01', '2025-03-01', '2025-03-31', $9,
         55000, 1808, $10, 'state', $11, $12, $12)`,
      [id, agencyId, runA, agreementA, rateA, caseA, child, provider, days, amount, status, SYSTEM_USER],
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
       VALUES ($1, $2, 'SYN-273-1', 'open', 'rfs.service-case', 1, 'out-of-home', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, birth_date, created_by, updated_by)
       VALUES ($1, $2, 'SYN-273-C', 'SYN', 'Child', '2016-03-01', $3, $3)`,
      [child, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES ($1, $2, 'SYN-PRV-273', 'SYN Guardian Home', 'foster-home', 'licensed', 2, $3, $3)`,
      [provider, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type,
         start_on, end_on, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'guardianship', 'state-guardianship', '2025-01-29', '2034-03-01', 'approved', 1, $5, $5)`,
      [agreementA, agencyA, caseA, child, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.subsidy_rate_period (id, agency_id, agreement_id, provider_ref_id, begin_on, end_on,
         approved_end_on, monthly_cents, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, '2025-01-29', '2026-01-28', '2026-01-28', 55000, 'approved', 1, $5, $5)`,
      [rateA, agencyA, agreementA, provider, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.payment_run (id, agency_id, period_month, type, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, '2025-03-01', 'subsidy', 'draft', 1, $3, $3)`,
      [runA, agencyA, SYSTEM_USER],
    );
    await insertLine(lineA, agencyA);
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows the lines only to their agency and refuses writes into another agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM finance.subsidy_payment')).rowCount).toBe(0);
    expect((await client.query('UPDATE finance.subsidy_payment SET version = version + 1')).rowCount).toBe(0);
    await asTenant(agencyA);
    expect((await client.query('SELECT id FROM finance.subsidy_payment')).rowCount).toBe(1);
    await client.query('SAVEPOINT s');
    await expect(insertLine(uuidv7(), agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT s');
  });

  it('pays a rate period month once, unless the earlier line was cancelled', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT s');
    await expect(insertLine(uuidv7(), agencyA)).rejects.toThrow(/subsidy_payment_period_month_uq/);
    await client.query('ROLLBACK TO SAVEPOINT s');
    await client.query(`UPDATE finance.subsidy_payment SET status = 'cancelled' WHERE id = $1`, [lineA]);
    await insertLine(uuidv7(), agencyA);
  });

  it('keeps the status, funding, amount and dates valid', async () => {
    await asTenant(agencyA);
    await refused(
      `UPDATE finance.subsidy_payment SET status = 'paid' WHERE id = $1`,
      [lineA],
      /subsidy_payment_status_check/,
    );
    await refused(
      `UPDATE finance.subsidy_payment SET funding_source = 'county' WHERE id = $1`,
      [lineA],
      /subsidy_payment_funding_check/,
    );
    await refused(
      `UPDATE finance.subsidy_payment SET amount_cents = -1 WHERE id = $1`,
      [lineA],
      /subsidy_payment_amount_check/,
    );
    await refused(
      `UPDATE finance.subsidy_payment SET service_to = '2025-02-28' WHERE id = $1`,
      [lineA],
      /subsidy_payment_dates_check/,
    );
    await refused(
      `UPDATE finance.subsidy_payment SET program = 'kinship' WHERE id = $1`,
      [lineA],
      /subsidy_payment_program_check/,
    );
  });

  it('does not allow hard deletes (DM8) and captures changes in the row audit', async () => {
    await asTenant(agencyA);
    await refused('DELETE FROM finance.subsidy_payment', [], /permission denied/);
    await client.query(`UPDATE finance.subsidy_payment SET version = version + 1 WHERE id = $1`, [lineA]);
    const rows = await client.query(`SELECT action FROM audit.row_change WHERE row_id = $1 ORDER BY seq`, [
      lineA,
    ]);
    expect(rows.rows.map((r) => r.action)).toEqual(['insert', 'update', 'update']);
  });
});
