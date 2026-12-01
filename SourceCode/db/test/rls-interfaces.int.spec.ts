import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for the adapter framework tables (increment 166; ADR-007, DM1, DM8): visible
 * only to their agency, never written into another agency, never hard-deleted, captured in the row
 * audit with the frozen file content masked; the adapter runtime role is confined by its grants.
 * One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';
const TABLES = [
  'adapter_config',
  'adapter_cursor',
  'outbound_file',
  'exchange_message',
  'exchange_attempt',
  'inbound_message',
];

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (adapter framework tables)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const fileA = uuidv7();
  const messageA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const insertConfig = (agencyId: string) =>
    client.query(
      `INSERT INTO interfaces.adapter_config (id, agency_id, adapter_id, enabled, mapping_version, transport, endpoint_name, created_by, updated_by)
       VALUES ($1, $2, 'afcars-file', true, 1, 'file', 'syn-drop', $3, $3)`,
      [uuidv7(), agencyId, SYSTEM_USER],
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
    await insertConfig(agencyA);
    await client.query(
      `INSERT INTO interfaces.outbound_file (id, agency_id, kind, source_type, source_id, file_name, content_type, content, sha256, byte_length, created_by, updated_by)
       VALUES ($1, $2, 'afcars-ooh', 'reporting.afcars-run', $1, 'SYN.xml', 'application/xml', '<SYN/>', 'syn', 6, $3, $3)`,
      [fileA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO interfaces.exchange_message (id, agency_id, adapter_id, direction, idempotency_key, status, mapping_version, transport, created_by, updated_by)
       VALUES ($1, $2, 'afcars-file', 'outbound', 'afcars-file:SYN-1', 'pending', 1, 'file', $3, $3)`,
      [messageA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO interfaces.exchange_attempt (id, agency_id, message_id, attempt_no, started_at, finished_at, outcome, created_by, updated_by)
       VALUES ($1, $2, $3, 1, now(), now(), 'failed', $4, $4)`,
      [uuidv7(), agencyA, messageA, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows configurations, files, messages and attempts only to their agency', async () => {
    await asTenant(agencyB);
    for (const table of TABLES)
      expect((await client.query(`SELECT id FROM interfaces.${table}`)).rowCount, table).toBe(0);
    await asTenant(agencyA);
    expect((await client.query('SELECT id FROM interfaces.exchange_message')).rows.map((r) => r.id)).toEqual([
      messageA,
    ]);
    expect((await client.query('SELECT id FROM interfaces.exchange_attempt')).rowCount).toBe(1);
  });

  it('refuses a configuration written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertConfig(agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes (DM8)', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM interfaces.exchange_message')).rejects.toThrow(
      /permission denied/,
    );
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });

  it('captures changes in the row audit, masking the frozen file content (increment 136)', async () => {
    const audited = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid
         JOIN pg_namespace n ON n.oid = k.relnamespace
        WHERE g.tgname = 'zz_row_audit' AND n.nspname = 'interfaces' AND k.relname = ANY($1)`,
      [TABLES],
    );
    expect(Number(audited.rows[0]!.n)).toBe(TABLES.length);
    await asTenant(agencyA);
    const change = await client.query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit.row_change WHERE table_name = 'interfaces.outbound_file' AND row_id = $1`,
      [fileA],
    );
    expect(change.rows[0]?.after['content']).toBe('***');
  });

  it('the adapter runtime reads across tenants but cannot change a configuration or delete', async () => {
    await client.query('SAVEPOINT runtime');
    await client.query('RESET ROLE');
    await client.query('SET LOCAL ROLE ccwis_adapter_runtime');
    await asTenant(agencyA);
    expect(
      (await client.query('SELECT id FROM interfaces.adapter_config WHERE agency_id = $1', [agencyA]))
        .rowCount,
    ).toBe(1);
    await client.query(`UPDATE interfaces.exchange_message SET status = 'sending' WHERE id = $1`, [messageA]);
    await expect(client.query('UPDATE interfaces.adapter_config SET enabled = false')).rejects.toThrow(
      /permission denied/,
    );
    await client.query('ROLLBACK TO SAVEPOINT runtime');
    await client.query('SAVEPOINT runtime_delete');
    await client.query('RESET ROLE');
    await client.query('SET LOCAL ROLE ccwis_adapter_runtime');
    await expect(client.query('DELETE FROM interfaces.exchange_attempt')).rejects.toThrow(
      /permission denied/,
    );
    await client.query('ROLLBACK TO SAVEPOINT runtime_delete');
    await client.query('SET LOCAL ROLE ccwis_app');
  });
});
