import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Increment 230 (migration 0187; OOH-D-46): person.health_record.details stays under tenant
 * isolation and the row audit. It defaults to `{}`, must be a JSON object, is not visible or
 * writable across agencies, and its changes are captured. One transaction, rolled back. Synthetic
 * data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security and row audit (increment 230 health record details)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const personA = uuidv7();
  const personB = uuidv7();
  const recordA = uuidv7();
  const stay = {
    hospitalization: { hospitalName: 'SYN General Hospital', admittedOn: '2026-09-03', overstay: 'no' },
  };

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const addPerson = (id: string, agencyId: string, number: string) =>
    client.query(
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
       VALUES ($1, $2, $3, 'SYN Child', 'SYN Family', $4, $4)`,
      [id, agencyId, number, SYSTEM_USER],
    );
  const addRecord = (id: string, agencyId: string, personId: string, details?: unknown) =>
    client.query(
      details === undefined
        ? `INSERT INTO person.health_record (id, agency_id, person_id, type, description, created_by, updated_by)
           VALUES ($1, $2, $3, 'hospitalization', 'SYN stay', $4, $4)`
        : `INSERT INTO person.health_record (id, agency_id, person_id, type, description, details, created_by, updated_by)
           VALUES ($1, $2, $3, 'hospitalization', 'SYN stay', $5::jsonb, $4, $4)`,
      details === undefined
        ? [id, agencyId, personId, SYSTEM_USER]
        : [id, agencyId, personId, SYSTEM_USER, JSON.stringify(details)],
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
    await addPerson(personB, agencyB, 'SYN-P-230B');
    await asTenant(agencyA);
    await addPerson(personA, agencyA, 'SYN-P-230A');
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('defaults details to an empty object and stores a hospitalization for the agency', async () => {
    await asTenant(agencyA);
    const plain = uuidv7();
    await addRecord(plain, agencyA, personA);
    await addRecord(recordA, agencyA, personA, stay);
    const rows = (
      await client.query<{ id: string; details: unknown }>(
        `SELECT id, details FROM person.health_record WHERE id = ANY($1)`,
        [[plain, recordA]],
      )
    ).rows;
    expect(rows.find((r) => r.id === plain)?.details).toEqual({});
    expect(rows.find((r) => r.id === recordA)?.details).toEqual(stay);
  });

  it('refuses details that are not an object', async () => {
    await asTenant(agencyA);
    for (const bad of [[], 'SYN', null]) {
      await client.query('SAVEPOINT not_object');
      await expect(addRecord(uuidv7(), agencyA, personA, bad)).rejects.toThrow(
        /health_record_details_object|not-null|null value/,
      );
      await client.query('ROLLBACK TO SAVEPOINT not_object');
    }
  });

  it('hides details from another agency and refuses writing them there', async () => {
    await asTenant(agencyB);
    expect(
      (await client.query(`SELECT details FROM person.health_record WHERE id = $1`, [recordA])).rowCount,
    ).toBe(0);
    const touched = await client.query(
      `UPDATE person.health_record SET details = '{}'::jsonb WHERE id = $1`,
      [recordA],
    );
    expect(touched.rowCount).toBe(0);
    await client.query('SAVEPOINT cross_tenant');
    await expect(addRecord(uuidv7(), agencyA, personA, stay)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
    await asTenant(agencyA);
    expect(
      (
        await client.query<{ details: unknown }>(`SELECT details FROM person.health_record WHERE id = $1`, [
          recordA,
        ])
      ).rows[0]?.details,
    ).toEqual(stay);
  });

  it('captures a change to details in the row audit', async () => {
    await asTenant(agencyA);
    await client.query(
      `UPDATE person.health_record
          SET details = jsonb_set(details, '{hospitalization,dischargedOn}', '"2026-09-20"') WHERE id = $1`,
      [recordA],
    );
    const change = (
      await client.query<{ after: Record<string, unknown> }>(
        `SELECT after FROM audit.row_change WHERE row_id = $1 AND action = 'update'`,
        [recordA],
      )
    ).rows[0];
    expect(change?.after).toHaveProperty('details');
    const triggers = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid
         JOIN pg_namespace s ON s.oid = k.relnamespace
        WHERE s.nspname = 'person' AND k.relname = 'health_record'
          AND g.tgname = 'zz_row_audit' AND g.tgenabled = 'O'`,
    );
    expect(triggers.rows[0]?.n).toBe('1');
  });
});
