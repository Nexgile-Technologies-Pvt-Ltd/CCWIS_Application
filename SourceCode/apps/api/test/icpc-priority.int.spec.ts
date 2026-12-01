import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 180 (fidelity audit ICPC-5, ICPC-8, ICPC-14, ICPC-21): a priority request under ICPC
 * Regulation No. 7 adds Form 101 and the business-day tasks; copying a request; the Form 100B
 * placement status and the closure reason. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());

describe.skipIf(!url)('ICPC priority requests, copy and Form 100B (increment 180)', () => {
  let t: T;
  const as = async (u = 'caseworker') => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const ok = (expected: number) => (r: { status: number; body: unknown }) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const view = async () =>
    (
      await api()
        .get(`/api/v1/icpc/cases/${s['case']}/requests`)
        .set(await as())
        .expect(200)
    ).body.requests as { id: string; version: number; [k: string]: unknown }[];
  const byId = async (id: string) => (await view()).find((r) => r.id === id)!;
  const put = async (path: string, body: object, expected = 200, user = 'caseworker') => {
    const version = String((await byId(path.split('/')[0]!)).version);
    const auth = await as(user);
    return (
      await api()
        .put(`/api/v1/icpc/requests/${path}`)
        .set({ ...auth, 'If-Match': version })
        .send(body)
        .expect(ok(expected))
    ).body;
  };
  const post = async (path: string, body: object, expected = 201, user = 'caseworker') =>
    (
      await api()
        .post(`/api/v1/icpc/${path}`)
        .set(await as(user))
        .send(body)
        .expect(ok(expected))
    ).body;
  const timers = (recordId: string) =>
    tenantQuery<{ key: string; status: string }>(
      t.pool,
      t.agencyId,
      'SELECT key, status FROM workflow.timer WHERE record_id = $1 ORDER BY created_at',
      [recordId],
    );
  const approve = async (user: string, kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(user))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(user))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve' })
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
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        compact: ['state'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id, 'Priorityfield');
    s['child'] = opened.child;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await as())
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await as())
      .send({ kind: 'service-connection', note: 'SYN: placement with a grandparent out of state' })
      .expect(201);
    await approve('director', 'investigation.case-request');
    s['case'] = (
      await api()
        .get(inv)
        .set(await as())
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('a priority request: parent or relative only, the ground and order date, Form 101 and the task', async () => {
    const create = async (placementType: string) =>
      (
        await post(`cases/${s['case']}/requests`, {
          childPersonIds: [s['child']],
          receivingState: 'WI',
          placementType,
          resourceName: 'SYN Grandparent Birch',
        })
      )[0].id as string;
    const residential = await create('residential');
    const refused = await put(
      `${residential}/priority`,
      { priority: true, priorityReason: 'young-child', priorityOrderOn: today() },
      422,
    );
    expect(refused.details[0].code).toBe('NOT_ELIGIBLE');
    s['req'] = await create('relative');
    await put(`${s['req']}/priority`, { priority: true, priorityOrderOn: today() }, 422);
    await put(
      `${s['req']}/priority`,
      { priority: true, priorityReason: 'not-a-ground', priorityOrderOn: today() },
      422,
    );
    const saved = await put(`${s['req']}/priority`, {
      priority: true,
      priorityReason: 'young-child',
      priorityOrderOn: today(),
    });
    expect(saved).toMatchObject({ priority: true, priorityReason: 'young-child' });
    const row = await byId(s['req']!);
    expect((row['documents'] as { key: string }[]).map((d) => d.key)).toContain('form-101');
    expect(await timers(s['req']!)).toEqual([{ key: 'icpc-priority-submit', status: 'open' }]);
  });

  it('copying a request: a new draft with the same details and priority, its own checklist', async () => {
    const [copy] = await post(`requests/${s['req']}/copy`, {});
    expect(copy).toMatchObject({
      status: 'draft',
      copiedFromId: s['req'],
      receivingState: 'WI',
      placementType: 'relative',
      resourceName: 'SYN Grandparent Birch',
      priority: true,
      checklist: [],
    });
    expect(copy.requestNumber).not.toBe((await byId(s['req']!))['requestNumber']);
    await post(`requests/${s['req']}/copy`, { childPersonIds: [t.users['caseworker']!.id] }, 422);
  });

  it('sent, decided in time, then the 100B placement status and the closure reason', async () => {
    const id = s['req']!;
    for (const d of (await byId(id))['documents'] as { key: string }[])
      await put(`${id}/checklist/${d.key}`, { completedOn: today() });
    await post(`requests/${id}/transitions/submit`, {});
    expect(await timers(id)).toEqual([{ key: 'icpc-priority-submit', status: 'satisfied' }]);
    await put(`${id}/placement-status`, { status: 'placed', on: today() }, 422);
    await approve('compact', 'icpc.outgoing-review');
    expect((await timers(id)).map((x) => `${x.key}:${x.status}`)).toContain('icpc-priority-decision:open');
    await post(
      `requests/${id}/decision`,
      { outcome: 'approved', decisionOn: today(), note: 'SYN: approved by Wisconsin.' },
      201,
      'compact',
    );
    expect((await timers(id)).map((x) => `${x.key}:${x.status}`)).toContain(
      'icpc-priority-decision:satisfied',
    );

    await put(
      `${id}/placement-status`,
      { status: 'changed', on: today(), reason: 'SYN', newPlacement: 'SYN' },
      422,
    );
    await put(`${id}/placement-status`, { status: 'placed', on: today(), sentOn: today() });
    await put(`${id}/placement-status`, { status: 'placed', on: today() }, 422);
    await put(`${id}/placement-status`, { status: 'changed', on: today(), reason: 'SYN: moved' }, 422);
    await put(`${id}/placement-status`, {
      status: 'changed',
      on: today(),
      reason: 'SYN: moved',
      newPlacement: 'SYN Aunt Cedar',
    });
    const ended = await put(`${id}/placement-status`, {
      status: 'terminated',
      on: today(),
      reason: 'SYN: custody returned',
    });
    expect((ended.placementStatus as { status: string }[]).map((x) => x.status)).toEqual([
      'placed',
      'changed',
      'terminated',
    ]);

    const close = `requests/${id}/transitions/close`;
    expect((await post(close, { reason: 'SYN: supervision ended.' }, 422)).details[0].field).toBe(
      'closureReason',
    );
    await post(close, { reason: 'SYN: supervision ended.', closureReason: 'nope' }, 422);
    const closed = await post(close, {
      reason: 'SYN: supervision ended.',
      closureReason: 'custody-returned',
      closureSentOn: today(),
    });
    expect(closed).toMatchObject({
      status: 'closed',
      closureReason: 'custody-returned',
      closureSentOn: today(),
    });
    const reopened = await post(`requests/${id}/transitions/reopen`, {});
    expect(reopened).toMatchObject({ status: 'draft', closureReason: null });
  });
});
