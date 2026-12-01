import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation, checks and row audit for the guardianship and adoption subsidy model (increment
 * 271, migrations 0201 and 0202; ADR-007, ADR-014, DM1, DM8): agreements, rate periods, annual
 * reviews, suspensions and changes are visible only to their agency, never written into another
 * agency, never hard-deleted, keep their status vocabulary and date order, and are captured in the
 * row audit. One transaction, rolled back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

const TABLES = [
  'subsidy_agreement',
  'subsidy_rate_period',
  'subsidy_annual_review',
  'subsidy_suspension',
  'subsidy_change',
] as const;

describe.skipIf(!url)('row-level security and audit (subsidy agreements, increment 271)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const child = uuidv7();
  const agreementA = uuidv7();
  const rateA = uuidv7();
  const reviewA = uuidv7();
  const suspensionA = uuidv7();
  const changeA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const refused = async (sql: string, params: unknown[], pattern: RegExp) => {
    await client.query('SAVEPOINT s');
    await expect(client.query(sql, params)).rejects.toThrow(pattern);
    await client.query('ROLLBACK TO SAVEPOINT s');
  };
  const insertAgreement = (id: string, agencyId: string, program = 'guardianship', status = 'incomplete') =>
    client.query(
      `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type,
         start_on, end_on, status, workflow_version, signatures, checklist_answers, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, 'title-iv-e-guardianship', '2025-01-29', '2034-03-01', $6, 1,
         '{"signer1":{"dataUrl":"data:image/png;base64,AAAA","capturedAt":"2025-01-27","capturedBy":"SYN"}}',
         '{"cashAssistance":"yes","cashAssistanceCents":25000}', $7, $7)`,
      [id, agencyId, caseA, child, program, status, SYSTEM_USER],
    );
  const insertRate = (
    id: string,
    agencyId: string,
    begin = '2025-01-29',
    end = '2026-01-28',
    cents = 55000,
  ) =>
    client.query(
      `INSERT INTO finance.subsidy_rate_period (id, agency_id, agreement_id, begin_on, end_on, monthly_cents,
         status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'incomplete', 1, $7, $7)`,
      [id, agencyId, agreementA, begin, end, cents, SYSTEM_USER],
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
       VALUES ($1, $2, 'SYN-271-1', 'open', 'rfs.service-case', 1, 'out-of-home', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, birth_date, created_by, updated_by)
       VALUES ($1, $2, 'SYN-271-C', 'SYN', 'Child', '2016-03-01', $3, $3)`,
      [child, agencyA, SYSTEM_USER],
    );
    await insertAgreement(agreementA, agencyA);
    await insertRate(rateA, agencyA);
    await client.query(
      `INSERT INTO finance.subsidy_annual_review (id, agency_id, agreement_id, review_on, form_key, form_version,
         answers, completed, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, '2026-01-28', 'finance.gap-annual-review', 1, '{"q1":"yes"}', true, 'review', 1, $4, $4)`,
      [reviewA, agencyA, agreementA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.subsidy_suspension (id, agency_id, agreement_id, reason, from_on, approved_from_on,
         notes, source, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, 'child-entered-out-of-home-care', '2025-09-03', '2025-09-03',
         'System generated suspension', 'system', 'approved', 1, $4, $4)`,
      [suspensionA, agencyA, agreementA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.subsidy_change (id, agency_id, agreement_id, kind, effective_on, extend_to, status,
         workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, 'extension', '2034-03-01', '2037-02-28', 'review', 1, $4, $4)`,
      [changeA, agencyA, agreementA, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows every subsidy record only to its agency', async () => {
    await asTenant(agencyB);
    for (const t of TABLES) expect((await client.query(`SELECT id FROM finance.${t}`)).rowCount, t).toBe(0);
    await asTenant(agencyA);
    for (const t of TABLES) expect((await client.query(`SELECT id FROM finance.${t}`)).rowCount, t).toBe(1);
    const row = await client.query(
      'SELECT signatures, checklist_answers, documents, single_parent FROM finance.subsidy_agreement WHERE id = $1',
      [agreementA],
    );
    expect(row.rows[0]).toMatchObject({
      signatures: { signer1: { capturedBy: 'SYN' } },
      checklist_answers: { cashAssistanceCents: 25000 },
      documents: [],
      single_parent: false,
    });
  });

  it('refuses records written into another agency, and updates from another agency', async () => {
    await asTenant(agencyA);
    await refused(
      `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, status,
         workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'adoption', 'incomplete', 1, $5, $5)`,
      [uuidv7(), agencyB, caseA, child, SYSTEM_USER],
      /row-level security/,
    );
    await refused(
      `INSERT INTO finance.subsidy_suspension (id, agency_id, agreement_id, reason, from_on, source, status,
         workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, 'other', '2025-10-01', 'worker', 'review', 1, $4, $4)`,
      [uuidv7(), agencyB, agreementA, SYSTEM_USER],
      /row-level security/,
    );
    await asTenant(agencyB);
    for (const t of TABLES) {
      const changed = await client.query(`UPDATE finance.${t} SET version = version + 1`);
      expect(changed.rowCount, t).toBe(0);
    }
  });

  it('keeps the programs, the status vocabulary and one open agreement per child and program', async () => {
    await asTenant(agencyA);
    await refused(
      `UPDATE finance.subsidy_agreement SET program = 'kinship' WHERE id = $1`,
      [agreementA],
      /subsidy_agreement_program_check/,
    );
    await refused(
      `UPDATE finance.subsidy_agreement SET status = 'submitted' WHERE id = $1`,
      [agreementA],
      /subsidy_agreement_status_check/,
    );
    for (const t of [
      'subsidy_rate_period',
      'subsidy_annual_review',
      'subsidy_suspension',
      'subsidy_change',
    ]) {
      await refused(`UPDATE finance.${t} SET status = 'ended'`, [], new RegExp(`${t}_status_check`));
    }
    await refused(
      `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, status,
         workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'guardianship', 'incomplete', 1, $5, $5)`,
      [uuidv7(), agencyA, caseA, child, SYSTEM_USER],
      /subsidy_agreement_open_uq/,
    );
    // An adoption agreement for the same child is a different program; a denied one does not count.
    await insertAgreement(uuidv7(), agencyA, 'adoption');
    await insertAgreement(uuidv7(), agencyA, 'guardianship', 'denied');
  });

  it('keeps dates in order, amounts positive and change values complete', async () => {
    await asTenant(agencyA);
    await refused(
      `UPDATE finance.subsidy_agreement SET end_on = '2024-01-01' WHERE id = $1`,
      [agreementA],
      /subsidy_agreement_dates_check/,
    );
    await refused(
      `UPDATE finance.subsidy_agreement SET extended_to = '2030-01-01' WHERE id = $1`,
      [agreementA],
      /subsidy_agreement_extension_check/,
    );
    await refused(
      `INSERT INTO finance.subsidy_rate_period (id, agency_id, agreement_id, begin_on, end_on, monthly_cents,
         status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, '2026-01-29', '2026-01-28', 100, 'incomplete', 1, $4, $4)`,
      [uuidv7(), agencyA, agreementA, SYSTEM_USER],
      /subsidy_rate_period_dates_check/,
    );
    await refused(
      `UPDATE finance.subsidy_rate_period SET monthly_cents = 0 WHERE id = $1`,
      [rateA],
      /subsidy_rate_period_amount_check/,
    );
    await refused(
      `UPDATE finance.subsidy_suspension SET to_on = '2025-09-01' WHERE id = $1`,
      [suspensionA],
      /subsidy_suspension_dates_check/,
    );
    await refused(
      `UPDATE finance.subsidy_suspension SET source = 'auto' WHERE id = $1`,
      [suspensionA],
      /subsidy_suspension_source_check/,
    );
    await refused(
      `UPDATE finance.subsidy_change SET kind = 'switch-payee' WHERE id = $1`,
      [changeA],
      /subsidy_change_values_check/,
    );
    await refused(
      `UPDATE finance.subsidy_change SET kind = 'rate' WHERE id = $1`,
      [changeA],
      /subsidy_change_kind_check/,
    );
    // Ending a rate period early keeps the approved end in force while the new end is reviewed.
    await client.query(
      `UPDATE finance.subsidy_rate_period SET status = 'review', approved_end_on = end_on, end_on = '2025-06-30'
        WHERE id = $1`,
      [rateA],
    );
    const rate = await client.query(
      `SELECT to_char(end_on, 'YYYY-MM-DD') AS e, to_char(approved_end_on, 'YYYY-MM-DD') AS a
         FROM finance.subsidy_rate_period WHERE id = $1`,
      [rateA],
    );
    expect(rate.rows[0]).toEqual({ e: '2025-06-30', a: '2026-01-28' });
  });

  it('does not allow hard deletes (DM8)', async () => {
    await asTenant(agencyA);
    for (const t of TABLES) await refused(`DELETE FROM finance.${t}`, [], /permission denied/);
  });

  it('captures changes in the row audit (increment 136)', async () => {
    await asTenant(agencyA);
    const audited = await client.query<{ relname: string }>(
      `SELECT k.relname FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid
         JOIN pg_namespace n ON n.oid = k.relnamespace
        WHERE g.tgname = 'zz_row_audit' AND n.nspname = 'finance' AND k.relname LIKE 'subsidy_%'`,
    );
    // Increment 273 adds subsidy_payment (its own RLS test); these five are all audited.
    expect(audited.rows.map((r) => r.relname)).toEqual(expect.arrayContaining([...TABLES]));
    await client.query(
      `UPDATE finance.subsidy_suspension SET to_on = '2025-10-06', version = version + 1 WHERE id = $1`,
      [suspensionA],
    );
    const rows = await client.query(`SELECT action FROM audit.row_change WHERE row_id = $1 ORDER BY seq`, [
      suspensionA,
    ]);
    expect(rows.rows.map((r) => r.action)).toEqual(['insert', 'update']);
  });
});
