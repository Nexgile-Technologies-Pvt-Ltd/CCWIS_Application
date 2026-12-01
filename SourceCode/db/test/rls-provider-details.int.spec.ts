import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 250 (spec part B, B6; migration 0193): the provider details on `provider.provider_ref`
 * keep the table's tenant isolation (ADR-007, DM1) and row audit (increment 136), and the database
 * refuses a malformed phone. One transaction, rolled back. Synthetic data only (555-01xx).
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security and audit (provider details)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const providerA = uuidv7();
  const childA = uuidv7();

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
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity,
         phone, organization_name, primary_worker, program_name, preferred, category, kinship_child_person_ids,
         created_by, updated_by)
       VALUES ($1, $2, 'SYN-PRV-250', 'SYN Kinship Home Rowan', 'kin-home', 'licensed', 2,
         '555-0150', 'SYN Family Services', 'SYN Coordinator Lee', 'SYN Kin Program', true, 'kinship-home',
         ARRAY[$3]::uuid[], $4, $4)`,
      [providerA, agencyA, childA, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows the provider details only to the provider’s agency', async () => {
    await asTenant(agencyB);
    expect(
      (await client.query('SELECT phone FROM provider.provider_ref WHERE id = $1', [providerA])).rowCount,
    ).toBe(0);
    await asTenant(agencyA);
    const { rows } = await client.query(
      `SELECT phone, organization_name, primary_worker, program_name, preferred, category, kinship_child_person_ids
         FROM provider.provider_ref WHERE id = $1`,
      [providerA],
    );
    expect(rows).toEqual([
      {
        phone: '555-0150',
        organization_name: 'SYN Family Services',
        primary_worker: 'SYN Coordinator Lee',
        program_name: 'SYN Kin Program',
        preferred: true,
        category: 'kinship-home',
        kinship_child_person_ids: [childA],
      },
    ]);
  });

  it('cannot change another agency’s provider details or write a provider into it', async () => {
    await asTenant(agencyB);
    const r = await client.query(
      `UPDATE provider.provider_ref SET preferred = false, phone = '555-0199' WHERE id = $1`,
      [providerA],
    );
    expect(r.rowCount).toBe(0);
    await refused(
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, phone, created_by, updated_by)
       VALUES ($1, $2, 'SYN-PRV-250B', 'SYN Foster Home Cross', 'foster-home', 'licensed', 1, '555-0151', $3, $3)`,
      [uuidv7(), agencyA, SYSTEM_USER],
      /row-level security/,
    );
    await asTenant(agencyA);
    const { rows } = await client.query('SELECT phone, preferred FROM provider.provider_ref WHERE id = $1', [
      providerA,
    ]);
    expect(rows[0]).toEqual({ phone: '555-0150', preferred: true });
  });

  it('defaults preferred to false and refuses a malformed phone', async () => {
    await asTenant(agencyA);
    const other = uuidv7();
    await client.query(
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES ($1, $2, 'SYN-PRV-250C', 'SYN Foster Home Plain', 'foster-home', 'licensed', 1, $3, $3)`,
      [other, agencyA, SYSTEM_USER],
    );
    const { rows } = await client.query(
      'SELECT preferred, phone, kinship_child_person_ids FROM provider.provider_ref WHERE id = $1',
      [other],
    );
    expect(rows[0]).toEqual({ preferred: false, phone: null, kinship_child_person_ids: null });
    await refused(
      `UPDATE provider.provider_ref SET phone = 'call the office' WHERE id = $1`,
      [providerA],
      /provider_ref_phone_format/,
    );
  });

  it('records a change of the details in the row audit (increment 136), unmasked', async () => {
    await asTenant(agencyA);
    await client.query(
      `UPDATE provider.provider_ref SET phone = '(555) 012-0152', preferred = false, kinship_child_person_ids = '{}'
        WHERE id = $1`,
      [providerA],
    );
    const { rows } = await client.query<{ before: Record<string, unknown>; after: Record<string, unknown> }>(
      `SELECT before, after FROM audit.row_change WHERE row_id = $1 AND action = 'update' ORDER BY seq`,
      [providerA],
    );
    expect(rows.at(-1)).toEqual({
      before: { phone: '555-0150', preferred: true, kinship_child_person_ids: [childA] },
      after: { phone: '(555) 012-0152', preferred: false, kinship_child_person_ids: [] },
    });
  });
});
