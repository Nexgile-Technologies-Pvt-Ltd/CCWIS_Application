import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 161 (migration 0153): document versions and legal holds stay inside their agency, are
 * captured by the row audit, and the application role cannot delete them. One transaction, rolled
 * back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (document versions and legal holds)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const category = uuidv7();
  const doc = uuidv7();
  const version = uuidv7();
  const hold = uuidv7();
  const subject = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);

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
      `INSERT INTO documents.document_category (id, agency_id, key, label, retention_class, created_by, updated_by)
       VALUES ($1, $2, 'case-records', 'Case records', 'case', $3, $3)`,
      [category, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO documents.document (id, agency_id, category_id, subject_type, subject_id, title, content_type,
         object_key, source, about_person_ids, created_by, updated_by)
       VALUES ($1, $2, $3, 'person.person', $4, 'SYN letter', 'application/pdf', $5, 'uploaded', $6, $7, $7)`,
      [doc, agencyA, category, subject, `${agencyA}/syn-161-a`, [subject], SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO documents.document_version (id, agency_id, document_id, number, content_type, object_key,
         created_by, updated_by)
       VALUES ($1, $2, $3, 1, 'application/pdf', $4, $5, $5)`,
      [version, agencyA, doc, `${agencyA}/syn-161-a`, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO documents.legal_hold (id, agency_id, scope, document_id, reason, created_by, updated_by)
       VALUES ($1, $2, 'document', $3, 'SYN litigation', $4, $4)`,
      [hold, agencyA, doc, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows versions and holds only to their agency', async () => {
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM documents.document_version')).rowCount).toBe(0);
    expect((await client.query('SELECT id FROM documents.legal_hold')).rowCount).toBe(0);
    await asTenant(agencyA);
    expect(
      (await client.query('SELECT id FROM documents.document_version WHERE id = $1', [version])).rowCount,
    ).toBe(1);
    expect((await client.query('SELECT id FROM documents.legal_hold WHERE id = $1', [hold])).rowCount).toBe(
      1,
    );
  });

  it('refuses rows written into another agency', async () => {
    await asTenant(agencyB);
    await client.query('SAVEPOINT other_agency');
    await expect(
      client.query(
        `INSERT INTO documents.legal_hold (id, agency_id, scope, document_id, reason, created_by, updated_by)
         VALUES ($1, $2, 'document', $3, 'SYN', $4, $4)`,
        [uuidv7(), agencyA, doc, SYSTEM_USER],
      ),
    ).rejects.toThrow();
    await client.query('ROLLBACK TO SAVEPOINT other_agency');
    await asTenant(agencyA);
  });

  it('captures the row audit and does not let the application delete a hold', async () => {
    const audited = await client.query(
      `SELECT table_name, action FROM audit.row_change WHERE row_id = ANY($1::uuid[]) ORDER BY seq`,
      [[version, hold]],
    );
    expect(audited.rows).toEqual([
      { table_name: 'documents.document_version', action: 'insert' },
      { table_name: 'documents.legal_hold', action: 'insert' },
    ]);
    await client.query('SAVEPOINT del');
    await expect(client.query('DELETE FROM documents.legal_hold WHERE id = $1', [hold])).rejects.toThrow();
    await client.query('ROLLBACK TO SAVEPOINT del');
  });
});
