import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 273 (ADR-014; ADP4-39; Q8, Q9, Q11): the subsidy payment run pays approved rate periods
 * of approved guardianship and adoption agreements; the fiscal supervisor approves the run; a rate
 * period's month is paid once; the case's Payments tab lists the lines with the rail facts. The
 * agreements, rate periods, suspensions and the IV-E determination are written directly (their
 * screens and routes come in increments 274–278). Synthetic data and amounts only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = 86_400_000;
const dateIn = (days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() + days * day));

describe.skipIf(!url)('subsidy payment run (increment 273)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const q = <R extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    tenantQuery<R>(t.pool, t.agencyId, sql, params);
  const approve = async (kind: string, by: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(by))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(by))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
  };
  const fin = () => as('finWorker');
  const createRun = async (month: string) =>
    (
      await api()
        .post('/api/v1/finance/runs')
        .set(await fin())
        .send({ month, type: 'subsidy' })
        .expect(201)
    ).body;
  const runView = async (id: string) =>
    (
      await api()
        .get(`/api/v1/finance/runs/${id}`)
        .set(await fin())
        .expect(200)
    ).body;
  const person = async (n: string, birth: string) =>
    (
      await q<{ id: string }>(
        `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, birth_date, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, 'SYN', $3, $4, $5, $5) RETURNING id`,
        [t.agencyId, `SYN-273-${n}`, `Child ${n}`, birth, t.users['supervisor']!.id],
      )
    )[0]!.id;
  const provider = async (ext: string, name: string) =>
    (
      await q<{ id: string }>(
        `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, 'foster-home', 'licensed', 2, $4, $4) RETURNING id`,
        [t.agencyId, ext, name, t.users['supervisor']!.id],
      )
    )[0]!.id;
  const agreement = async (
    child: string,
    program: string,
    type: string,
    startOn: string,
    endOn: string,
    provider1: string,
    iveId: string | null = null,
  ) =>
    (
      await q<{ id: string }>(
        `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type,
           start_on, end_on, provider1_ref_id, ive_determination_id, status, workflow_version, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, 'approved', 1, $10, $10) RETURNING id`,
        [
          t.agencyId,
          s['case'],
          child,
          program,
          type,
          startOn,
          endOn,
          provider1,
          iveId,
          t.users['supervisor']!.id,
        ],
      )
    )[0]!.id;
  const rate = async (
    agreementId: string,
    payee: string | null,
    begin: string,
    end: string,
    cents: number,
    approved: boolean,
  ) =>
    (
      await q<{ id: string }>(
        `INSERT INTO finance.subsidy_rate_period (id, agency_id, agreement_id, provider_ref_id, begin_on, end_on,
           approved_end_on, monthly_cents, status, workflow_version, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, 1, $9, $9) RETURNING id`,
        [
          t.agencyId,
          agreementId,
          payee,
          begin,
          end,
          approved ? end : null,
          cents,
          approved ? 'approved' : 'review',
          t.users['supervisor']!.id,
        ],
      )
    )[0]!.id;
  const suspension = async (agreementId: string, from: string, approved: boolean) =>
    q(
      `INSERT INTO finance.subsidy_suspension (id, agency_id, agreement_id, reason, from_on, approved_from_on,
         source, status, workflow_version, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'child-entered-out-of-home-care', $3, $4, $5, $6, 1, $7, $7)`,
      [
        t.agencyId,
        agreementId,
        from,
        approved ? from : null,
        approved ? 'system' : 'worker',
        approved ? 'approved' : 'review',
        t.users['supervisor']!.id,
      ],
    );

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        finworker: ROLE_GRANTS['finworker']!,
        fiscalsup: ROLE_GRANTS['fiscalsup']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
        director: ['director'],
        finWorker: ['finworker'],
        fiscalSupervisor: ['fiscalsup'],
        adminOne: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    const cw = () => as('caseworker');
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await cw())
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await cw())
      .send({ kind: 'service-connection', note: 'SYN: subsidy case' })
      .expect(201);
    await approve('investigation.case-request', 'director');
    s['case'] = (
      await api()
        .get(inv)
        .set(await cw())
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);

    s['guardian'] = await provider('SYN-PRV-273A', 'SYN Guardian Home Aspen');
    s['parent'] = await provider('SYN-PRV-273B', 'SYN Adoptive Home Birch');
    s['child2'] = await person('2', '2016-09-14');
    s['child3'] = await person('3', '2017-02-02');
    // Q8: an approved, eligible IV-E guardianship determination of the child.
    s['ive'] = (
      await q<{ id: string }>(
        `INSERT INTO eligibility.assistance_determination (id, agency_id, case_id, child_person_id, program, kind,
           status, outcome, workflow_version, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, 'guardianship', 'initial', 'approved', 'eligible-reimbursable', 1, $4, $4)
         RETURNING id`,
        [t.agencyId, s['case'], s['child'], t.users['supervisor']!.id],
      )
    )[0]!.id;
    // Guardianship, Title IV-E type: $550.00 a month from 2025-01-29; the next period waits for review.
    s['gap'] = await agreement(
      s['child']!,
      'guardianship',
      'title-iv-e-guardianship',
      '2025-01-29',
      '2034-03-01',
      s['guardian']!,
      s['ive']!,
    );
    s['gapRate'] = await rate(s['gap']!, s['guardian']!, '2025-01-29', '2026-01-28', 55000, true);
    await rate(s['gap']!, s['guardian']!, '2026-01-29', '2027-01-28', 60000, false);
    // Re-entry into care: payments suspended from 2025-09-03 (system, approved).
    await suspension(s['gap']!, '2025-09-03', true);
    // Adoption, state type: $400.00 a month from 2025-03-10, then $420.00 through a date after today.
    s['adp'] = await agreement(
      s['child2']!,
      'adoption',
      'state-adoption',
      '2025-03-10',
      '2034-09-14',
      s['parent']!,
    );
    await rate(s['adp']!, null, '2025-03-10', '2026-03-09', 40000, true);
    await rate(s['adp']!, s['parent']!, '2026-03-10', dateIn(100), 42000, true);
    // A worker suspension still with the supervisor does not stop payment (Q11).
    await suspension(s['adp']!, '2025-03-15', false);
    // A type that does not pay monthly (Medicaid only) is never in the run.
    s['medicaid'] = await agreement(
      s['child3']!,
      'adoption',
      'title-iv-e-adoption-medicaid-only',
      '2025-03-01',
      '2035-02-02',
      s['parent']!,
    );
    await rate(s['medicaid']!, s['parent']!, '2025-03-01', '2026-02-28', 10000, true);
  }, 240_000);

  afterAll(async () => {
    await t?.close();
  });

  it('pays approved rate periods: a whole month, a partial month, the funding source per Q8', async () => {
    const run = await createRun('2025-03');
    // Guardianship whole month 55000 (IV-E); adoption Mar 10–31: 22 × 1315 (40000 × 12 / 365) = 28930.
    expect(run).toMatchObject({ type: 'subsidy', paymentCount: 2, totalCents: 83930, iveCents: 55000 });
    const view = await runView(run.id);
    expect(view.subsidyPayments).toHaveLength(2);
    expect(view.subsidyPayments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          agreementId: s['gap'],
          providerRefId: s['guardian'],
          providerName: 'SYN Guardian Home Aspen',
          serviceFrom: '2025-03-01',
          serviceTo: '2025-03-31',
          days: 31,
          amountCents: 55000,
          fundingSource: 'title-iv-e',
          status: 'draft',
          paymentNumber: expect.any(String),
          detailNumber: expect.any(String),
        }),
        expect.objectContaining({
          agreementId: s['adp'],
          // The period names no payee: the agreement's first provider is paid.
          providerRefId: s['parent'],
          serviceFrom: '2025-03-10',
          days: 22,
          dailyRateCents: 1315,
          amountCents: 28930,
          fundingSource: 'state',
        }),
      ]),
    );
    // A second subsidy run for the month waits until this one is decided.
    await api()
      .post('/api/v1/finance/runs')
      .set(await fin())
      .send({ month: '2025-03', type: 'subsidy' })
      .expect(422);
    await api()
      .post(`/api/v1/finance/runs/${run.id}/transitions/submit`)
      .set(await fin())
      .expect(201);
    await approve('finance.payment-run', 'fiscalSupervisor');
    const approved = await runView(run.id);
    expect(approved.status).toBe('approved');
    expect(approved.subsidyPayments.map((p: { status: string }) => p.status)).toEqual([
      'approved',
      'approved',
    ]);
    // The month is paid once: another run finds nothing to pay.
    expect((await createRun('2025-03')).paymentCount).toBe(0);
    const audit = await q<{ action: string }>(
      `SELECT action FROM audit.audit_event WHERE entity_id = $1 ORDER BY occurred_at`,
      [run.id],
    );
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['finance.run-created', 'finance.run-submitted', 'finance.run-approved']),
    );
  });

  it('frees a cancelled run’s lines for the next run; approved suspensions are not paid', async () => {
    const first = await createRun('2025-09');
    // Guardianship suspended from 09-03: 2 days; adoption whole month.
    expect(first).toMatchObject({ paymentCount: 2, totalCents: 2 * 1808 + 40000, iveCents: 2 * 1808 });
    await api()
      .post(`/api/v1/finance/runs/${first.id}/transitions/cancel`)
      .set(await fin())
      .expect(201);
    expect(
      (await runView(first.id)).subsidyPayments.every((p: { status: string }) => p.status === 'cancelled'),
    ).toBe(true);
    const again = await createRun('2025-09');
    expect(again).toMatchObject({ paymentCount: 2, totalCents: 2 * 1808 + 40000 });
    // October: the guardianship is suspended all month; only the adoption is paid.
    const october = await createRun('2025-10');
    expect(october).toMatchObject({ paymentCount: 1, totalCents: 40000, iveCents: 0 });
  });

  it('refuses a run type that does not exist, and the retired assistance run (increment 285)', async () => {
    await api()
      .post('/api/v1/finance/runs')
      .set(await fin())
      .send({ month: '2025-03', type: 'assistance' })
      .expect(422);
  });

  it('lists the case subsidy payments with the rail facts, for those who may read the case', async () => {
    const res = (
      await api()
        .get(`/api/v1/finance/cases/${s['case']}/subsidy-payments`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    // Approved March lines are paid; September and October lines wait in their runs.
    expect(res.payments.filter((p: { status: string }) => p.status === 'paid')).toHaveLength(2);
    expect(res.payments.filter((p: { status: string }) => p.status === 'pending')).toHaveLength(3);
    expect(res.payments[0]).toMatchObject({
      paymentNumber: expect.any(String),
      detailNumber: expect.any(String),
      serviceFrom: expect.any(String),
      serviceTo: expect.any(String),
      amountCents: expect.any(Number),
    });
    const gap = res.agreements.find((a: { id: string }) => a.id === s['gap']);
    expect(gap).toMatchObject({
      program: 'guardianship',
      suspension: { state: 'suspended', fromOn: '2025-09-03', toOn: null },
      lastPayment: { periodMonth: '2025-03-01', amountCents: 55000 },
      currentRate: null,
      // Suspended from 09-03 with no end: nothing is left to pay after September.
      nextPaymentMonth: null,
    });
    const adp = res.agreements.find((a: { id: string }) => a.id === s['adp']);
    expect(adp).toMatchObject({
      program: 'adoption',
      suspension: { state: 'pending', fromOn: '2025-03-15' },
      currentRate: { monthlyCents: 42000, payeeName: 'SYN Adoptive Home Birch' },
      nextPaymentMonth: '2025-11',
    });
    expect(res.children.map((c: { personId: string }) => c.personId)).toEqual(
      expect.arrayContaining([s['child'], s['child2']]),
    );
    // A worker without the case cannot read it.
    await api()
      .get(`/api/v1/finance/cases/${s['case']}/subsidy-payments`)
      .set(await as('otherWorker'))
      .expect(403);
    // The client payment history (finance) lists the paid subsidy lines.
    const history = (
      await api()
        .get(`/api/v1/finance/clients/${s['child']}/payments`)
        .set(await fin())
        .expect(200)
    ).body;
    const rows = Array.isArray(history) ? history : (history.rows ?? history.payments ?? []);
    expect(rows.some((r: { paymentType: string }) => r.paymentType === 'subsidy')).toBe(true);
  });
});
