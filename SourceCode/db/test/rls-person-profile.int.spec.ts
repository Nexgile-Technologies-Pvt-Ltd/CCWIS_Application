import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for the person profile sections (ADR-007, DM1): visible only to their agency,
 * never written into another agency, never hard-deleted. One transaction, rolled back. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

const SECTIONS: [string, string, string][] = [
  ['person.person_name', 'type, given_name, family_name', "'alias', 'SYN', 'Alias'"],
  ['person.person_identifier', 'type, value', "'medicaid', 'SYN000001'"],
  ['person.person_address', 'type, line1, city', "'home', '1 SYN Street', 'SYN City'"],
  ['person.contact_method', 'type, value', "'mobile', '555-0100'"],
  ['person.education_record', 'school', "'SYN Elementary'"],
  ['person.health_record', 'type, description', "'condition', 'SYN asthma'"],
  ['person.income_record', 'source, amount_cents, frequency', "'employment', 120000, 'monthly'"],
  // Increment 88: worker safety answers and program assignments.
  ['person.worker_safety', 'question, answer', "'danger-to-worker', 'no'"],
  [
    'person.program_assignment',
    'record_type, record_id, program_area, start_on',
    "'casework.service-case', gen_random_uuid(), 'in-home-services', current_date",
  ],
];

const ICWA: [string, string, string][] = [
  ['icwa.inquiry', 'asked_on, respondent, response', "current_date, 'parent', 'reason-to-know'"],
  [
    'icwa.tribal_affiliation',
    'tribe, status, source, effective_on',
    "'syn-tribe-a', 'member', 'SYN', current_date",
  ],
  [
    'icwa.determination',
    'version_no, status, workflow_version, applies, basis, determined_on',
    "1, 'provisional', 1, true, 'SYN', current_date",
  ],
];

describe.skipIf(!url)('row-level security (person profile sections)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const personA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const insert = (table: string, columns: string, values: string, agencyId: string) =>
    client.query(
      `INSERT INTO ${table} (id, agency_id, person_id, ${columns}, created_by, updated_by)
       VALUES ($1, $2, $3, ${values}, $4, $4)`,
      [uuidv7(), agencyId, personA, SYSTEM_USER],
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
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
       VALUES ($1, $2, 'SYN-P-1', 'SYN Child', 'SYN Family', $3, $3)`,
      [personA, agencyA, SYSTEM_USER],
    );
    for (const [table, columns, values] of SECTIONS) await insert(table, columns, values, agencyA);
    for (const [table, columns, values] of ICWA)
      await client.query(
        `INSERT INTO ${table} (id, agency_id, child_person_id, ${columns}, created_by, updated_by) VALUES ($1, $2, $3, ${values}, $4, $4)`,
        [uuidv7(), agencyA, personA, SYSTEM_USER],
      );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows every section only to its agency', async () => {
    await asTenant(agencyB);
    for (const [table] of [...SECTIONS, ...ICWA])
      expect((await client.query(`SELECT id FROM ${table}`)).rowCount).toBe(0);
    await asTenant(agencyA);
    for (const [table] of SECTIONS) expect((await client.query(`SELECT id FROM ${table}`)).rowCount).toBe(1);
  });

  it('refuses a section written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(
      insert('person.health_record', 'type, description', "'condition', 'SYN'", agencyB),
    ).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes (DM8 soft delete)', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM person.income_record')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });
});
