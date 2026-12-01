import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { JobRunner } from '../src/modules/workflow/internal/job-runner.js';
import { SYSTEM_USER_ID } from '../src/modules/platform/platform.api.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 51 exit criterion (42 U.S.C. 675(5)(I); Minnesota RFP flow mn-wf-youth-credit-report):
 * a 15-year-old in care is found eligible; without an SSN on file the check is blocked until the
 * family worker verifies identity; the state batch administrator sends the batch, records each
 * bureau's result (one fails and is sent again); the family worker reviews the reports with the
 * youth and notes a dispute. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());

describe.skipIf(!url)('Youth credit checks', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const cw = async () => as('caseworker');
  const post = async (user: string, path: string, body: object, expected = 201) =>
    api()
      .post(`/api/v1/casework/${path}`)
      .set(await as(user))
      .send(body)
      .expect((r) => status(r, expected));
  const check = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/credit-checks`)
        .set(await cw())
        .expect(200)
    ).body.checks[0];
  const approve = async (kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        state: ROLE_GRANTS['state']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        batch: ['state'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['youth'] = opened.child;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await cw())
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await cw())
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(201);
    await approve('investigation.case-request');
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
    const removal = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await cw())
        .send({
          childPersonId: s['youth'],
          removedAt: ago(40),
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the youth was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/casework/removals/${removal}/transitions/submit`)
      .set(await cw())
      .expect(201);
    await approve('casework.removal');
    // The youth is 15 (the report helper records a younger child).
    const birth = new Date();
    birth.setUTCFullYear(birth.getUTCFullYear() - 15);
    await tenantQuery(t.pool, t.agencyId, 'UPDATE person.person SET birth_date = $1 WHERE id = $2', [
      birth.toISOString().slice(0, 10),
      s['youth'],
    ]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('finds the youth eligible; without an SSN the check is blocked until identity is verified', async () => {
    await post('caseworker', 'credit-checks/identify', {}, 403);
    expect((await post('batch', 'credit-checks/identify', {})).body).toEqual({ ready: 0, blocked: 1 });
    expect((await post('batch', 'credit-checks/identify', {})).body).toEqual({ ready: 0, blocked: 0 });
    let c = await check();
    expect(c).toMatchObject({ status: 'blocked', youthName: expect.stringContaining('Rowan') });
    s['check'] = c.id;
    await post('caseworker', `credit-checks/${c.id}/identity`, { method: 'ssn' }, 422);
    await post('caseworker', `credit-checks/${c.id}/identity`, { method: 'alternative', note: 'SYN' }, 422);
    await api()
      .post(`/api/v1/persons/${s['youth']}/sections/identifiers`)
      .set(await cw())
      .send({ type: 'ssn', value: 'SYN000000015' })
      .expect(201);
    await post('batch', `credit-checks/${c.id}/identity`, { method: 'ssn' }, 403);
    await post('caseworker', `credit-checks/${c.id}/identity`, { method: 'ssn' });
    c = await check();
    expect(c).toMatchObject({ status: 'validated', identityMethod: 'ssn' });
  });

  it('sends the batch, records each bureau; a failed bureau is sent again', async () => {
    const id = s['check']!;
    const first = (await post('batch', 'credit-checks/batch', {})).body;
    expect(first.count).toBe(1);
    await post('batch', 'credit-checks/batch', {}, 422);
    await post('batch', `credit-checks/${id}/results`, { bureau: 'equifax', outcome: 'no-record' });
    await post('batch', `credit-checks/${id}/results`, {
      bureau: 'experian',
      outcome: 'failed',
      note: 'SYN: file rejected',
    });
    await post('batch', `credit-checks/${id}/results`, { bureau: 'not-a-bureau', outcome: 'record' }, 422);
    await post('batch', `credit-checks/${id}/resubmit`, {});
    expect((await check()).status).toBe('validated');
    await post('batch', 'credit-checks/batch', {});
    let c = await check();
    expect(c.results.map((r: { bureau: string }) => r.bureau)).toEqual(['equifax']);
    await post('batch', `credit-checks/${id}/results`, { bureau: 'experian', outcome: 'no-record' });
    await post('batch', `credit-checks/${id}/results`, {
      bureau: 'transunion',
      outcome: 'record',
      note: "SYN: one account opened in the youth's name",
    });
    c = await check();
    expect(c.status).toBe('received');
    const sent = await tenantQuery<{ event_name: string }>(
      t.pool,
      t.agencyId,
      `SELECT event_name FROM audit.outbox_event WHERE event_name = 'casework.CreditCheckBatch.Submitted.v1'`,
    );
    expect(sent).toHaveLength(2);
    const view = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await cw())
        .expect(200)
    ).body;
    expect(JSON.stringify(view)).toContain('Review the credit reports with the youth');
    const all = (
      await api()
        .get('/api/v1/casework/credit-checks')
        .set(await as('batch'))
        .expect(200)
    ).body;
    expect(all).toHaveLength(1);
    await api()
      .get('/api/v1/casework/credit-checks')
      .set(await cw())
      .expect(403);
  });

  it('the family worker reviews the reports with the youth and notes a dispute', async () => {
    const id = s['check']!;
    await post(
      'caseworker',
      `credit-checks/${id}/review`,
      { reviewedOn: today(), note: 'SYN: went through all three reports.', disputeFiledOn: today() },
      422,
    );
    await post('caseworker', `credit-checks/${id}/review`, {
      reviewedOn: today(),
      note: 'SYN: went through all three reports with the youth.',
      disputeFiledOn: today(),
      disputeNote: 'SYN: TransUnion account not opened by the youth; dispute filed.',
    });
    expect(await check()).toMatchObject({ status: 'reviewed', disputeFiledOn: today() });
    const view = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await cw())
        .expect(200)
    ).body;
    const open = JSON.stringify(view.timers ?? view.openTimers ?? []);
    expect(open).not.toContain('Review the credit reports with the youth');
  });

  it('eligibility also runs by itself once a month; youth stay eligible until the end age (Q51)', async () => {
    // A year on: the last check is old, and the youth is 22, past the end age (21).
    const yearsAgo = (n: number) => {
      const d = new Date();
      d.setUTCFullYear(d.getUTCFullYear() - n);
      return d.toISOString().slice(0, 10);
    };
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE casework.credit_check SET created_at = now() - interval '13 months' WHERE person_id = $1`,
      [s['youth']],
    );
    await tenantQuery(t.pool, t.agencyId, 'UPDATE person.person SET birth_date = $1 WHERE id = $2', [
      yearsAgo(22),
      s['youth'],
    ]);
    const runner = t.app.get(JobRunner);
    const system = { agencyId: t.agencyId, userId: SYSTEM_USER_ID, correlationId: 'synthetic-jobs' };
    const job = async () =>
      (await runner.runDue(system, ['casework.credit-check-eligibility'])).find(
        (o) => o.job === 'casework.credit-check-eligibility',
      );
    expect(await job()).toMatchObject({
      status: 'done',
      period: today().slice(0, 7),
      result: { ready: 0, blocked: 0 },
    });
    // The period ran; starting the runner again runs nothing.
    expect(await job()).toMatchObject({ status: 'already-run' });
    // At 20 the youth is eligible again; the administrator's button still works any time.
    await tenantQuery(t.pool, t.agencyId, 'UPDATE person.person SET birth_date = $1 WHERE id = $2', [
      yearsAgo(20),
      s['youth'],
    ]);
    const found = (await post('batch', 'credit-checks/identify', {})).body;
    expect(found.ready + found.blocked).toBe(1);
  });
});
