import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Guards for every table, present and future (engineering-standard §6.3; DM1, DM3, DM8):
 * each table in a module schema has RLS enabled and forced, a tenant policy, and no DELETE grant;
 * audit rows cannot be changed; the outbox publisher can only stamp published_at.
 */
const url = process.env['DATABASE_URL'];
const MODULE_SCHEMAS = [
  'platform',
  'authz',
  'config',
  'documents',
  'audit',
  'person',
  'intake',
  'investigation',
  'workflow',
  'forms',
  'casework',
  'provider',
  'court',
  'eligibility',
  'finance',
  'icwa',
  'reporting',
  'icpc',
  'esign',
  'mobile',
];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('schema catalogue guards', () => {
  let client: pg.Client;

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url });
    await client.connect();
  });

  afterAll(async () => {
    await client?.end();
  });

  it('every module table has RLS enabled, forced and a tenant policy', async () => {
    const { rows } = await client.query<{
      table: string;
      rls: boolean;
      forced: boolean;
      policies: string;
    }>(
      `SELECT n.nspname || '.' || c.relname AS table, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
              (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid)::text AS policies
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind = 'r' AND n.nspname = ANY($1)`,
      [MODULE_SCHEMAS],
    );
    expect(rows.length).toBeGreaterThanOrEqual(85);
    const unsafe = rows.filter((r) => !r.rls || !r.forced || r.policies === '0').map((r) => r.table);
    expect(unsafe).toEqual([]);
  });

  it('the application role can never hard-delete', async () => {
    const { rows } = await client.query<{ table: string }>(
      `SELECT table_schema || '.' || table_name AS table FROM information_schema.role_table_grants
        WHERE grantee = 'ccwis_app' AND privilege_type = 'DELETE' AND table_schema = ANY($1)`,
      [MODULE_SCHEMAS],
    );
    expect(rows).toEqual([]);
  });

  describe('audit and outbox', () => {
    const agency = uuidv7();
    const eventId = uuidv7();

    beforeAll(async () => {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE ccwis_app');
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [agency]);
      await client.query(
        `INSERT INTO audit.audit_event (id, agency_id, actor_id, correlation_id, action, entity_type, entity_id)
         VALUES ($1, $2, $3, 'synthetic-corr', 'create', 'synthetic', $1)`,
        [eventId, agency, SYSTEM_USER],
      );
      await client.query(
        `INSERT INTO audit.outbox_event (id, agency_id, event_name, aggregate_id, correlation_id, payload)
         VALUES ($1, $2, 'config.ChangePackage.Promoted.v1', $1, 'synthetic-corr', '{}')`,
        [eventId, agency],
      );
    });

    afterAll(async () => {
      await client.query('ROLLBACK');
    });

    it('audit events are append-only for the application', async () => {
      await client.query('SAVEPOINT s1');
      await expect(client.query(`UPDATE audit.audit_event SET action = 'tampered'`)).rejects.toThrow(
        /permission denied/,
      );
      await client.query('ROLLBACK TO SAVEPOINT s1');
    });

    it('the outbox publisher sees all tenants but may only stamp published_at', async () => {
      await client.query('SAVEPOINT s2');
      await client.query('RESET ROLE');
      await client.query('SET LOCAL ROLE ccwis_outbox_publisher');
      await client.query(`SELECT set_config('app.tenant_id', '', true)`);
      const pending = await client.query('SELECT id FROM audit.outbox_event WHERE id = $1', [eventId]);
      expect(pending.rowCount).toBe(1);
      await client.query('UPDATE audit.outbox_event SET published_at = now() WHERE id = $1', [eventId]);
      await expect(client.query(`UPDATE audit.outbox_event SET payload = '{"x":1}'`)).rejects.toThrow(
        /permission denied/,
      );
      await client.query('ROLLBACK TO SAVEPOINT s2');
    });
  });
});
