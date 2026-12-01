import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for the court schema (ADR-007, DM1): visible only to the agency, never written
 * into another agency, never hard-deleted. One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (court schema)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const child = uuidv7();
  const action = uuidv7();
  const custody = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const insertAction = (id: string, agencyId: string) =>
    client.query(
      `INSERT INTO court.legal_action (id, agency_id, case_id, child_person_id, type, filed_on, court, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'cina', current_date, 'SYN Juvenile Court', 'open', $5, $5)`,
      [id, agencyId, caseA, child, SYSTEM_USER],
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
       VALUES ($1, $2, 'SVC-26-00001', 'open', 'rfs.service-case', 1, 'child-protection', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
       VALUES ($1, $2, 'SYN-P-1', 'SYN Child', 'SYN Family', $3, $3)`,
      [child, agencyA, SYSTEM_USER],
    );
    await insertAction(action, agencyA);
    await client.query(
      `INSERT INTO court.hearing (id, agency_id, case_id, legal_action_id, type, scheduled_at, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'shelter', now(), 'scheduled', $5, $5)`,
      [uuidv7(), agencyA, caseA, action, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO court.legal_custody (id, agency_id, case_id, child_person_id, custodian, from_on, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'agency', current_date, $5, $5)`,
      [custody, agencyA, caseA, child, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows court records only to their agency', async () => {
    await asTenant(agencyB);
    for (const table of ['court.legal_action', 'court.hearing', 'court.legal_custody'])
      expect((await client.query(`SELECT id FROM ${table}`)).rowCount).toBe(0);
    await asTenant(agencyA);
    expect((await client.query('SELECT id FROM court.legal_action')).rows.map((r) => r.id)).toEqual([action]);
  });

  it('refuses a petition written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertAction(uuidv7(), agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes (DM8 soft delete)', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM court.hearing')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });

  // Increment 227 (OOH-D-12, migration 0186): legal custody is corrected and soft-deleted with a reason.
  it('cannot delete another agency’s legal custody', async () => {
    await asTenant(agencyB);
    const r = await client.query(
      `UPDATE court.legal_custody SET deleted_at = now(), deleted_reason = 'SYN mistake' WHERE id = $1`,
      [custody],
    );
    expect(r.rowCount).toBe(0);
    await asTenant(agencyA);
    const { rows } = await client.query('SELECT deleted_at FROM court.legal_custody WHERE id = $1', [
      custody,
    ]);
    expect(rows[0].deleted_at).toBeNull();
  });

  it('refuses a legal custody delete without a reason', async () => {
    await asTenant(agencyA);
    for (const reason of [null, '   ']) {
      await client.query('SAVEPOINT no_reason');
      await expect(
        client.query(`UPDATE court.legal_custody SET deleted_at = now(), deleted_reason = $2 WHERE id = $1`, [
          custody,
          reason,
        ]),
      ).rejects.toThrow(/legal_custody_deleted_reason/);
      await client.query('ROLLBACK TO SAVEPOINT no_reason');
    }
    await client.query('SAVEPOINT hard_delete_custody');
    await expect(client.query('DELETE FROM court.legal_custody WHERE id = $1', [custody])).rejects.toThrow(
      /permission denied/,
    );
    await client.query('ROLLBACK TO SAVEPOINT hard_delete_custody');
  });

  it('records the soft delete and its reason in the row audit (increment 136)', async () => {
    await asTenant(agencyA);
    await client.query(
      `UPDATE court.legal_custody SET deleted_at = now(), deleted_reason = 'SYN recorded on the wrong child'
       WHERE id = $1`,
      [custody],
    );
    const { rows } = await client.query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit.row_change WHERE row_id = $1 AND action = 'update' ORDER BY seq`,
      [custody],
    );
    expect(rows.at(-1)?.after).toMatchObject({ deleted_reason: 'SYN recorded on the wrong child' });
    expect(rows.at(-1)?.after['deleted_at']).toBeTruthy();
  });

  // Increment 241 (OOH-12, migration 0192): court case numbers, and the hearing's court case.
  const insertCourtCase = (
    id: string,
    agencyId: string,
    number = 'SYN-CC-0001',
    endOn: string | null = null,
  ) =>
    client.query(
      `INSERT INTO court.court_case (id, agency_id, case_id, client_person_id, court_case_number, start_on, end_on,
         created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, current_date, $6, $7, $7)`,
      [id, agencyId, caseA, child, number, endOn, SYSTEM_USER],
    );

  it('isolates court case numbers by agency and links a hearing to one', async () => {
    const courtCase = uuidv7();
    await asTenant(agencyA);
    await insertCourtCase(courtCase, agencyA);
    const r = await client.query(
      `UPDATE court.hearing SET court_case_id = $1 WHERE legal_action_id = $2 RETURNING court_case_id`,
      [courtCase, action],
    );
    expect(r.rows[0]?.court_case_id).toBe(courtCase);
    await asTenant(agencyB);
    expect((await client.query('SELECT id FROM court.court_case')).rowCount).toBe(0);
    const write = await client.query(
      `UPDATE court.court_case SET court_case_number = 'SYN-X' WHERE id = $1`,
      [courtCase],
    );
    expect(write.rowCount).toBe(0);
    await asTenant(agencyA);
    await client.query('SAVEPOINT cc_cross');
    await expect(insertCourtCase(uuidv7(), agencyB)).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cc_cross');
    await client.query('SAVEPOINT cc_delete');
    await expect(client.query('DELETE FROM court.court_case WHERE id = $1', [courtCase])).rejects.toThrow(
      /permission denied/,
    );
    await client.query('ROLLBACK TO SAVEPOINT cc_delete');
  });

  it('refuses a blank court case number and an end before the start', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cc_blank');
    await expect(insertCourtCase(uuidv7(), agencyA, '   ')).rejects.toThrow(/court_case_number_not_blank/);
    await client.query('ROLLBACK TO SAVEPOINT cc_blank');
    await client.query('SAVEPOINT cc_end');
    await expect(insertCourtCase(uuidv7(), agencyA, 'SYN-CC-0002', '2000-01-01')).rejects.toThrow(
      /court_case_end_after_start/,
    );
    await client.query('ROLLBACK TO SAVEPOINT cc_end');
  });

  it('records a court case number in the row audit (increment 136)', async () => {
    const courtCase = uuidv7();
    await asTenant(agencyA);
    await insertCourtCase(courtCase, agencyA, 'SYN-CC-0003');
    const { rows } = await client.query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit.row_change WHERE row_id = $1 AND action = 'insert'`,
      [courtCase],
    );
    expect(rows[0]?.after).toMatchObject({ court_case_number: 'SYN-CC-0003' });
  });
});
