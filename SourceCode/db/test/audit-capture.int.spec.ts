import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 136 (F3): the database records every change on business tables, masks sensitive
 * columns, and keeps the audit tables append-only. Everything runs in one rolled-back transaction.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

describe.skipIf(!url)('audit capture (increment 136)', () => {
  let client: pg.Client;
  const agency = uuidv7();
  const actor = uuidv7();
  const unit = uuidv7();

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url });
    await client.connect();
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE ccwis_app');
    await client.query(
      `SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true),
              set_config('app.correlation_id', 'syn-corr-136', true)`,
      [agency, actor],
    );
    await client.query(
      `INSERT INTO platform.agency (id, name, type, time_zone, created_by, updated_by)
       VALUES ($1, 'SYN Agency', 'state', 'America/Chicago', $2, $2)`,
      [agency, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  const changes = async (rowId: string) =>
    (
      await client.query<{
        action: string;
        before: Record<string, unknown>;
        after: Record<string, unknown>;
        actor_id: string;
        correlation_id: string;
      }>(
        'SELECT action, before, after, actor_id, correlation_id FROM audit.row_change WHERE row_id = $1 ORDER BY seq',
        [rowId],
      )
    ).rows;

  it('records insert and update with the changed columns, the actor and the correlation id', async () => {
    await client.query(
      `INSERT INTO platform.org_unit (id, agency_id, level, name, created_by, updated_by)
       VALUES ($1, $2, 'office', 'SYN Office', $3, $3)`,
      [unit, agency, SYSTEM_USER],
    );
    await client.query(
      `UPDATE platform.org_unit SET name = 'SYN Office Renamed', updated_at = now() WHERE id = $1`,
      [unit],
    );
    // Only updated_at: not a change.
    await client.query('UPDATE platform.org_unit SET updated_at = now() WHERE id = $1', [unit]);
    const rows = await changes(unit);
    expect(rows.map((r) => r.action)).toEqual(['insert', 'update']);
    expect(rows[0]!.after).toMatchObject({ name: 'SYN Office', level: 'office' });
    expect(rows[1]!.before).toEqual({ name: 'SYN Office' });
    expect(rows[1]!.after).toEqual({ name: 'SYN Office Renamed' });
    expect(rows[1]).toMatchObject({ actor_id: actor, correlation_id: 'syn-corr-136' });
  });

  it('masks sensitive columns', async () => {
    const person = uuidv7();
    const identifier = uuidv7();
    await client.query(
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
       VALUES ($1, $2, 'SYN-P-136', 'Avery', 'Testcase', $3, $3)`,
      [person, agency, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO person.person_identifier (id, agency_id, person_id, type, value, created_by, updated_by)
       VALUES ($1, $2, $3, 'medicaid', 'SYN00012345', $4, $4)`,
      [identifier, agency, person, SYSTEM_USER],
    );
    const [row] = await changes(identifier);
    expect(row!.after).toMatchObject({ type: 'medicaid', value: '***' });
    expect(JSON.stringify(row)).not.toContain('SYN00012345');
  });

  it('the application cannot write, change or delete audit records', async () => {
    for (const sql of [
      `INSERT INTO audit.row_change (id, agency_id, table_name, row_id, action) VALUES ('${uuidv7()}', '${agency}', 'x.y', '${unit}', 'insert')`,
      `UPDATE audit.row_change SET action = 'forged' WHERE row_id = '${unit}'`,
      `DELETE FROM audit.row_change WHERE row_id = '${unit}'`,
    ]) {
      await client.query('SAVEPOINT s');
      await expect(client.query(sql)).rejects.toThrow(/permission denied|append-only/);
      await client.query('ROLLBACK TO SAVEPOINT s');
    }
  });

  it('every business table (agency_id and a uuid id) has the capture trigger', async () => {
    const missing = await client.query<{ t: string }>(
      `SELECT c.table_schema || '.' || c.table_name AS t
         FROM information_schema.columns c
         JOIN information_schema.tables tb ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
        WHERE c.column_name = 'agency_id' AND c.table_schema NOT IN ('audit', 'drizzle')
          AND EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = c.table_schema
                       AND i.table_name = c.table_name AND i.column_name = 'id' AND i.data_type = 'uuid')
          AND NOT EXISTS (SELECT 1 FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid
                            JOIN pg_namespace n ON n.oid = k.relnamespace
                           WHERE g.tgname = 'zz_row_audit' AND n.nspname = c.table_schema AND k.relname = c.table_name)`,
    );
    expect(missing.rows.map((r) => r.t)).toEqual([]);
  });
});
