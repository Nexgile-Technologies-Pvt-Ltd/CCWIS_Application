import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, decide, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 272 (ADR-014; GAP4-7, GAP4-42; decision Q1): the dependents of the retired assistance
 * agreement read the guardianship and adoption subsidy model. A child with a guardianship agreement in
 * effect re-enters care: the approved removal creates the system suspension, approved, from the
 * removal date + 30 days (`finance.subsidy-parameters` auto-suspend-after-days), once per removal; an
 * agreement waiting for the supervisor is not suspended. The rows are synthetic (no routes until 274).
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const DAY = 86_400_000;
const localDay = (iso: string, plusDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(
    new Date(new Date(iso).getTime() + plusDays * DAY),
  );

describe.skipIf(!url)('Increment 272: the subsidy model replaces the earlier assistance links', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
    tenantQuery<R>(t.pool, t.agencyId, text, params);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Subsidyfield');
    Object.assign(s, { case: opened.caseId, child: opened.child });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('re-entry into care suspends the agreement in effect from the removal date + 30 days', async () => {
    const by = t.users['supervisor']!.id;
    const [approved] = await sql<{ id: string }>(
      `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type, start_on, end_on, status, workflow_version, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, 'guardianship', 'state-guardianship', $4, '2037-03-02', 'approved', 1, $5, $5) RETURNING id`,
      [t.agencyId, s['case'], s['child'], localDay(ago(60)), by],
    );
    const [waiting] = await sql<{ id: string }>(
      `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type, status, workflow_version, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, 'adoption', 'state-adoption', 'review', 1, $4, $4) RETURNING id`,
      [t.agencyId, s['case'], s['child'], by],
    );
    const removedAt = ago(1);
    const removal = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          removedAt,
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: re-entry after the guardianship broke down.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id as string;
    await api()
      .post(`/api/v1/casework/removals/${removal}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    expect((await decide(api, as, 'casework.removal')).status).toBe(201);
    const suspensions = await sql(
      `SELECT agreement_id, reason, from_on::text, to_on, approved_from_on::text, source, status, removal_id::text
         FROM finance.subsidy_suspension`,
    );
    const fromOn = localDay(removedAt, 30);
    expect(suspensions).toEqual([
      {
        agreement_id: approved!.id,
        reason: 'child-entered-out-of-home-care',
        from_on: fromOn,
        to_on: null,
        approved_from_on: fromOn,
        source: 'system',
        status: 'approved',
        removal_id: removal,
      },
    ]);
    expect(suspensions.some((r) => r['agreement_id'] === waiting!.id)).toBe(false);
    const audit = await sql(
      `SELECT entity_id::text, after->>'agreementId' AS agreement FROM audit.audit_event WHERE action = 'finance.subsidy-suspended'`,
    );
    expect(audit).toEqual([{ entity_id: s['case'], agreement: approved!.id }]);
  });
});
