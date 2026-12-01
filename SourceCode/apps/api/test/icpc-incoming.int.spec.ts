import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 50 exit criterion (Minnesota RFP flow mn-wf-icpc-incoming, FR8.98, FR8.102,
 * FR8.125–FR8.127): the state compact administrator registers Wisconsin's request for two siblings
 * (one record each) and assigns a local worker, whose queue then shows the home study timeline; the
 * worker records the home study; the decision is recorded and sent back; the worker records
 * supervision and closes it. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());

describe.skipIf(!url)('ICPC incoming requests', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const list = async (user: string) =>
    (
      await api()
        .get('/api/v1/icpc/incoming')
        .set(await as(user))
        .expect(200)
    ).body;
  const post = async (user: string, path: string, body: object, expected = 201) =>
    api()
      .post(`/api/v1/icpc/incoming${path}`)
      .set(await as(user))
      .send(body)
      .expect((r) => status(r, expected));

  beforeAll(async () => {
    t = (await startTenant(
      {
        caseworker: ROLE_GRANTS['caseworker']!,
        casesup: ROLE_GRANTS['casesup']!,
        director: ROLE_GRANTS['director']!,
        state: ROLE_GRANTS['state']!,
        admin: ADMIN_GRANTS,
      },
      {
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
        supervisor: ['casesup'],
        director: ['director'],
        compact: ['state'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it("registers Wisconsin's request for two siblings, one record each", async () => {
    const body = {
      sendingState: 'WI',
      sendingReference: 'SYN-WI-4471',
      receivedOn: today(),
      placementType: 'relative',
      resourceName: 'SYN Uncle Basil',
      resourceAddress: 'SYN 9 Pine St, Duluth MN',
      children: [
        { givenName: 'SYN Ash', familyName: 'Fieldstone', birthDate: '2017-02-02' },
        { givenName: 'SYN Briar', familyName: 'Fieldstone', birthDate: '2019-05-05' },
      ],
    };
    await post('caseworker', '', body, 403);
    await post('compact', '', { ...body, receivedOn: '2099-01-01' }, 422);
    await post('compact', '', { ...body, sendingState: 'ZZ' }, 422);
    const made = (await post('compact', '', body)).body;
    expect(made).toHaveLength(2);
    expect(made[0].batchId).toBe(made[1].batchId);
    expect(made[0]).toMatchObject({ status: 'received', childGivenName: 'SYN Ash' });
    [s['ash'], s['briar']] = made.map((r: { id: string }) => r.id);
    expect(await list('caseworker')).toEqual([]);
  });

  it('assigns a local worker, whose queue shows the home study timeline', async () => {
    await post('compact', `/${s['ash']}/assign`, { workerId: t.users['director']!.id }, 422);
    await post('compact', `/${s['ash']}/assign`, { workerId: t.users['caseworker']!.id });
    const mine = await list('caseworker');
    expect(mine.map((r: { id: string }) => r.id)).toEqual([s['ash']]);
    expect(mine[0]).toMatchObject({ status: 'assigned', assignedName: expect.any(String) });
    const queue = (
      await api()
        .get('/api/v1/work/queue')
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    const items = [...queue.groups.today, ...queue.groups.new, ...queue.groups.upcoming];
    expect(items.some((i: { title: string }) => i.title.startsWith('ICPC home study due'))).toBe(true);
    const [timer] = await tenantQuery<{ due_at: Date; created_at: Date }>(
      t.pool,
      t.agencyId,
      `SELECT due_at, created_at FROM workflow.timer WHERE record_id = $1`,
      [s['ash']],
    );
    expect(Math.round((timer!.due_at.getTime() - timer!.created_at.getTime()) / 86_400_000)).toBe(60);
  });

  it('home study, the decision sent back, supervision and closure', async () => {
    const id = s['ash']!;
    await post(
      'compact',
      `/${id}/decision`,
      { outcome: 'approve', decisionOn: today(), note: 'SYN: too early' },
      422,
    );
    const study = {
      completedOn: today(),
      recommendation: 'approve',
      note: 'SYN: the home is safe and suitable.',
    };
    await post('otherWorker', `/${id}/home-study`, study, 403);
    await post('caseworker', `/${id}/home-study`, { ...study, completedOn: '2099-01-01' }, 422);
    await post('caseworker', `/${id}/home-study`, study);
    // Q50-1 (increment 62): approval opens a courtesy-supervision case, so it needs a supervisor.
    const decision = { outcome: 'approve', decisionOn: today(), note: 'SYN: approved for placement.' };
    const choices = (
      await api()
        .get('/api/v1/icpc/incoming/supervisors')
        .set(await as('compact'))
        .expect(200)
    ).body;
    expect(choices.courtesyCase).toBe(true);
    expect(choices.supervisors.map((u: { id: string }) => u.id)).toContain(t.users['supervisor']!.id);
    await post('compact', `/${id}/decision`, decision, 422);
    await post('compact', `/${id}/decision`, { ...decision, supervisorId: t.users['caseworker']!.id }, 422);
    await post('compact', `/${id}/decision`, { ...decision, supervisorId: t.users['supervisor']!.id });
    const [approved] = await list('caseworker');
    expect(approved).toMatchObject({
      status: 'approved',
      personId: expect.any(String),
      caseNumber: expect.stringMatching(/^SVC-/),
    });
    const courtesyCase = (
      await api()
        .get(`/api/v1/casework/cases/${approved.serviceCaseId}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(courtesyCase).toMatchObject({
      programArea: 'icpc-courtesy',
      worker: { id: t.users['caseworker']!.id },
      supervisor: { id: t.users['supervisor']!.id },
    });
    expect(courtesyCase.members).toEqual([
      expect.objectContaining({
        personId: approved.personId,
        roles: ['child'],
        person: expect.objectContaining({ givenName: approved.childGivenName }),
      }),
    ]);
    // Q50-2: the supervision report schedule (icpc.timeframes, 90 days by default).
    const queue = async () =>
      (
        await api()
          .get('/api/v1/work/queue')
          .set(await as('caseworker'))
          .expect(200)
      ).body.groups;
    const due = (groups: Record<string, { title: string; dueAt: string }[]>) =>
      Object.entries(groups)
        .filter(([group]) => group !== 'done')
        .flatMap(([, items]) => items)
        .filter((i) => i.title.startsWith('ICPC supervision report due'));
    const [first] = due(await queue());
    expect(first).toBeTruthy();
    expect(Date.parse(first!.dueAt) - Date.now()).toBeGreaterThan(89 * 86_400_000);
    const sent = await tenantQuery<{ event_name: string }>(
      t.pool,
      t.agencyId,
      `SELECT event_name FROM audit.outbox_event WHERE aggregate_id = $1`,
      [id],
    );
    expect(sent.map((e) => e.event_name)).toEqual(['icpc.IncomingDecision.Sent.v1']);
    await post('caseworker', `/${id}/supervision`, {
      on: today(),
      note: 'SYN: visit; the child is settling in well.',
    });
    // Each report starts the next due date; only one is open.
    expect(due(await queue())).toHaveLength(1);
    await post('caseworker', `/${id}/close`, { reason: 'SYN: Wisconsin closed its case.' });
    const [ash] = await list('caseworker');
    expect(ash).toMatchObject({
      status: 'closed',
      recommendation: 'approve',
      closeReason: 'SYN: Wisconsin closed its case.',
    });
    expect(ash.supervisionReports).toHaveLength(1);
    // Q62-1 (increment 74): the courtesy-supervision case closes with the request.
    const closedCase = (
      await api()
        .get(`/api/v1/casework/cases/${ash.serviceCaseId}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(closedCase).toMatchObject({ status: 'closed', closedAt: expect.any(String) });

    // The sibling's request is withdrawn by Wisconsin before assignment.
    await post('compact', `/${s['briar']}/close`, { reason: 'SYN: withdrawn by Wisconsin.' });
    const all = await list('compact');
    expect(all.find((r: { id: string }) => r.id === s['briar']).status).toBe('closed');
  });
});
