import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for receivable payment plans (increment 169; ADR-007, DM1): visible only to their
 * agency, never written into another agency, never hard-deleted, every change audited. One
 * transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (receivable payment plans)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const receivableA = uuidv7();
  const planA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const insertPlan = (id: string, agencyId: string) =>
    client.query(
      `INSERT INTO finance.receivable_payment_plan (id, agency_id, receivable_id, option, percent, monthly_cents,
         months, balance_cents, start_on, end_on, status, created_by, updated_by)
       VALUES ($1, $2, $3, 'monthly-amount', 20, 1000, 5, 5000, '2026-11-01', '2027-04-01', 'active', $4, $4)`,
      [id, agencyId, receivableA, SYSTEM_USER],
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
      `INSERT INTO finance.receivable (id, agency_id, provider_ref_id, source, reason, note, original_cents,
         balance_cents, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, 'manual', 'overpayment', 'SYN receivable', 5000, 5000, 'open', 3, $3, $3)`,
      [receivableA, agencyA, SYSTEM_USER],
    );
    await insertPlan(planA, agencyA);
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows payment plans only to their agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM finance.receivable_payment_plan')).rowCount).toBe(0);
    await asTenant(agencyA);
    expect(
      (await client.query('SELECT id FROM finance.receivable_payment_plan')).rows.map((r) => r.id),
    ).toEqual([planA]);
  });

  it('refuses a plan written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertPlan(uuidv7(), agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes (DM8)', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM finance.receivable_payment_plan')).rejects.toThrow(
      /permission denied/,
    );
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });

  it('captures changes in the row audit (increment 136)', async () => {
    const audited = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid
         JOIN pg_namespace n ON n.oid = k.relnamespace
        WHERE g.tgname = 'zz_row_audit' AND n.nspname = 'finance' AND k.relname = 'receivable_payment_plan'`,
    );
    expect(Number(audited.rows[0]!.n)).toBe(1);
  });
});
