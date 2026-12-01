import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 214 (migration 0185; owner decisions Q8, Q10): the columns added to person.person
 * (person_number_seq, photo_document_id, living_arrangement, living_arrangement_description) and to
 * person.person_identifier (verified) stay under tenant isolation and the row audit: the Person ID
 * is generated for the application role without a sequence grant, is unique per agency, and is not
 * visible or writable across agencies; changes to the new columns are captured. One transaction,
 * rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security and row audit (increment 214 person columns)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const personA = uuidv7();
  const personA2 = uuidv7();
  const personB = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const addPerson = (id: string, agencyId: string, number: string) =>
    client.query<{ person_number_seq: string }>(
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
       VALUES ($1, $2, $3, 'SYN Child', 'SYN Family', $4, $4) RETURNING person_number_seq`,
      [id, agencyId, number, SYSTEM_USER],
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
    await asTenant(agencyB);
    await addPerson(personB, agencyB, 'SYN-P-B1');
    await asTenant(agencyA);
    await addPerson(personA, agencyA, 'SYN-P-A1');
    await addPerson(personA2, agencyA, 'SYN-P-A2');
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('generates the Person ID for the application role, distinct numbers in order', async () => {
    await asTenant(agencyA);
    const rows = (
      await client.query<{ id: string; seq: string }>(
        `SELECT id, person_number_seq AS seq FROM person.person WHERE id = ANY($1) ORDER BY person_number_seq`,
        [[personA, personA2]],
      )
    ).rows;
    expect(rows.map((r) => r.id)).toEqual([personA, personA2]);
    expect(Number(rows[1]!.seq)).toBeGreaterThan(Number(rows[0]!.seq));
  });

  it('refuses a duplicate Person ID in the same agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT dup');
    await expect(
      client.query(
        `UPDATE person.person SET person_number_seq = (SELECT person_number_seq FROM person.person WHERE id = $1)
          WHERE id = $2`,
        [personA, personA2],
      ),
    ).rejects.toThrow(/person_number_seq_uq/);
    await client.query('ROLLBACK TO SAVEPOINT dup');
  });

  it('shows the new columns only to the agency and refuses writing them into another agency', async () => {
    await asTenant(agencyB);
    expect(
      (await client.query(`SELECT person_number_seq FROM person.person WHERE id = $1`, [personA])).rowCount,
    ).toBe(0);
    const touched = await client.query(
      `UPDATE person.person SET living_arrangement = 'college', photo_document_id = gen_random_uuid() WHERE id = $1`,
      [personA],
    );
    expect(touched.rowCount).toBe(0);
    await client.query('SAVEPOINT cross_tenant');
    await expect(
      client.query(
        `INSERT INTO person.person_identifier (id, agency_id, person_id, type, value, verified, created_by, updated_by)
         VALUES ($1, $2, $3, 'ssn', 'SYN000000214', true, $4, $4)`,
        [uuidv7(), agencyA, personA, SYSTEM_USER],
      ),
    ).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('captures changes to the new columns in the row audit', async () => {
    await asTenant(agencyA);
    const photo = uuidv7();
    await client.query(
      `UPDATE person.person SET living_arrangement = 'college', living_arrangement_description = 'SYN dorm',
         photo_document_id = $2 WHERE id = $1`,
      [personA, photo],
    );
    const identifier = uuidv7();
    await client.query(
      `INSERT INTO person.person_identifier (id, agency_id, person_id, type, value, created_by, updated_by)
       VALUES ($1, $2, $3, 'ssn', 'SYN000000214', $4, $4)`,
      [identifier, agencyA, personA, SYSTEM_USER],
    );
    await client.query(`UPDATE person.person_identifier SET verified = true WHERE id = $1`, [identifier]);
    const changes = (
      await client.query<{ table_name: string; action: string; after: Record<string, unknown> }>(
        `SELECT table_name, action, after FROM audit.row_change WHERE row_id = ANY($1) AND action = 'update'`,
        [[personA, identifier]],
      )
    ).rows;
    const person = changes.find((c) => c.table_name === 'person.person');
    expect(person?.after).toMatchObject({
      living_arrangement: 'college',
      living_arrangement_description: 'SYN dorm',
      photo_document_id: photo,
    });
    const id = changes.find((c) => c.table_name === 'person.person_identifier');
    expect(id?.after).toMatchObject({ verified: true });
    const triggers = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid
         JOIN pg_namespace s ON s.oid = k.relnamespace
        WHERE s.nspname = 'person' AND k.relname IN ('person', 'person_identifier')
          AND g.tgname = 'zz_row_audit' AND g.tgenabled = 'O'`,
    );
    expect(triggers.rows[0]?.n).toBe('2');
  });
});
