import { ICPC_SETTINGS, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 49 exit criterion (Minnesota RFP flow mn-wf-icpc-outgoing, FR8.95–FR8.113): the family
 * worker drafts ICPC requests for two siblings to a relative in another state, one request each in
 * one batch; submission waits for the required documents; the state compact administrator returns
 * one, sends the other, logs a communication, resends and records the receiving state's approval;
 * the worker closes it and reopens it. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());

describe.skipIf(!url)('ICPC outgoing requests', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const cw = async () => as('caseworker');
  const decide = async (
    user: string,
    kind: string,
    decision: 'approve' | 'return',
    note = 'SYN decision note',
  ) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(user))
      .expect(200);
    const item = list.body.find(
      (a: { kind: string; title: string }) => a.kind === kind && (!s['pick'] || a.title.includes(s['pick'])),
    );
    expect(item, `pending ${kind}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(user))
      .set('If-Match', String(item.version))
      .send({ decision, note })
      .expect(201);
  };
  const view = async (user = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/icpc/cases/${s['case']}/requests`)
        .set(await as(user))
        .expect(200)
    ).body;
  /** The request's version as the user's case view shows it (each PUT checks it). */
  const versionOf = async (id: string, user = 'caseworker') =>
    (await view(user)).requests.find((r: { id: string }) => r.id === id).version as number;
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);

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
        compact: ['state'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    s['parent'] = opened.parent;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await cw())
      .expect(201);
    s['sibling'] = (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({ givenName: 'Wren', familyName: 'Removalfield', birthDate: '2021-06-06' })
        .expect(201)
    ).body.id;
    await api()
      .post(`${inv}/requests`)
      .set(await cw())
      .send({ kind: 'service-connection', note: 'SYN: placement with a relative out of state' })
      .expect(201);
    await decide('director', 'investigation.case-request', 'approve');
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
    // The sibling joins the case (the report named one child; a sibling came to light later).
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO casework.case_member (id, agency_id, case_id, person_id, roles, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, ARRAY['child'], $4, $4)`,
      [t.agencyId, s['case'], s['sibling'], t.users['caseworker']!.id],
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  it('drafts one request per sibling in a batch; submission waits for the documents', async () => {
    const create = async (body: Record<string, unknown>, expected = 201) =>
      api()
        .post(`/api/v1/icpc/cases/${s['case']}/requests`)
        .set(await cw())
        .send({ receivingState: 'WI', placementType: 'relative', ...body })
        .expect((r) => status(r, expected));
    await create({ childPersonIds: [s['parent']] }, 422);
    await create({ childPersonIds: [s['child']], receivingState: 'XX' }, 422);
    const made = (await create({ childPersonIds: [s['child'], s['sibling']] })).body;
    expect(made).toHaveLength(2);
    expect(made[0].batchId).toBe(made[1].batchId);
    expect(made[0].requestNumber).toMatch(/^ICPC-\d{2}-\d{5}$/);
    [s['first'], s['second']] = made.map((r: { id: string }) => r.id);
    s['firstNumber'] = made[0].requestNumber;
    s['secondNumber'] = made[1].requestNumber;

    const first = (await view()).requests.find((r: { id: string }) => r.id === s['first']);
    expect(first.documents.map((d: { key: string }) => d.key)).toEqual([
      'form-100a',
      'court-order',
      'case-history',
      'case-plan',
      'financial-medical-plan',
    ]);
    const submit = async (id: string, expected: number) =>
      api()
        .post(`/api/v1/icpc/requests/${id}/transitions/submit`)
        .set(await cw())
        .expect((r) => status(r, expected));
    await submit(s['first']!, 422);
    const versions: Record<string, number> = {};
    for (const id of [s['first']!, s['second']!]) {
      versions[id] = await versionOf(id);
      versions[id] = (
        await api()
          .put(`/api/v1/icpc/requests/${id}`)
          .set({ ...(await cw()), 'If-Match': String(versions[id]) })
          .send({
            receivingState: 'WI',
            placementType: 'relative',
            resourceName: 'SYN Aunt Juniper',
            resourceAddress: 'SYN 1 Lake Rd, Madison WI',
          })
          .expect(200)
      ).body.version;
      for (const d of first.documents)
        versions[id] = (
          await api()
            .put(`/api/v1/icpc/requests/${id}/checklist/${d.key}`)
            .set({ ...(await cw()), 'If-Match': String(versions[id]) })
            .send({ completedOn: today() })
            .expect(200)
        ).body.version;
    }
    await api()
      .put(`/api/v1/icpc/requests/${s['first']}/checklist/facility-acceptance`)
      .set({ ...(await cw()), 'If-Match': String(versions[s['first']!]) })
      .send({ completedOn: today() })
      .expect(422);
    // Increment 132 (F4 phase 1): every save bumps the version; a stale If-Match is a 409.
    const read = (await view()).requests.find((r: { id: string }) => r.id === s['first']);
    expect(read.version).toBe(first.version + 1 + first.documents.length);
    const tick = async (version: number, expected: number) =>
      api()
        .put(`/api/v1/icpc/requests/${s['first']}/checklist/case-plan`)
        .set({ ...(await cw()), 'If-Match': String(version) })
        .send({ completedOn: today() })
        .expect((r) => status(r, expected));
    expect((await tick(read.version - 1, 409)).body.code).toBe('VERSION_CONFLICT');
    await tick(read.version, 200);
    await api()
      .put(`/api/v1/icpc/requests/${s['first']}`)
      .set({ ...(await cw()), 'If-Match': String(read.version) })
      .send({ receivingState: 'WI', placementType: 'relative' })
      .expect((r) => status(r, 409));
    await submit(s['first']!, 201);
    await submit(s['second']!, 201);
    // The supervisor reads but does not work the requests.
    await api()
      .post(`/api/v1/icpc/requests/${s['first']}/transitions/close`)
      .set(await as('supervisor'))
      .send({ reason: 'SYN' })
      .expect(403);
  });

  it('the compact administrator returns one and sends the other; decision, communications, resend', async () => {
    s['pick'] = s['secondNumber']!;
    await decide('compact', 'icpc.outgoing-review', 'return', 'SYN: the case history is out of date.');
    s['pick'] = s['firstNumber']!;
    await decide('compact', 'icpc.outgoing-review', 'approve');
    s['pick'] = '';
    let requests = (await view()).requests;
    const byId = (id: string) => requests.find((r: { id: string }) => r.id === id);
    expect(byId(s['second']!)).toMatchObject({
      status: 'draft',
      decisionNote: 'SYN: the case history is out of date.',
    });
    expect(byId(s['first']!)).toMatchObject({ status: 'sent', sendCount: 1 });

    const admin = (
      await api()
        .get('/api/v1/icpc/requests')
        .set(await as('compact'))
        .expect(200)
    ).body;
    expect(admin.find((r: { id: string }) => r.id === s['first'])).toMatchObject({
      childName: expect.stringContaining('Removalfield'),
      caseNumber: expect.stringMatching(/^SVC-/),
    });
    await api()
      .get('/api/v1/icpc/requests')
      .set(await cw())
      .expect(403);

    const url1 = `/api/v1/icpc/requests/${s['first']}`;
    await api()
      .post(`${url1}/communications`)
      .set(await as('compact'))
      .send({ direction: 'received', note: 'SYN: Wisconsin asked for the school records.' })
      .expect(201);
    await api()
      .post(`${url1}/resend`)
      .set(await as('compact'))
      .send({ note: 'SYN: school records added.' })
      .expect(201);
    await api()
      .post(`${url1}/decision`)
      .set(await as('compact'))
      .send({ outcome: 'approved', decisionOn: '2020-01-01', note: 'SYN: approved by Wisconsin.' })
      .expect(422);
    await api()
      .post(`${url1}/decision`)
      .set(await as('compact'))
      .send({ outcome: 'approved', decisionOn: today(), note: 'SYN: approved by Wisconsin.' })
      .expect(201);
    requests = (await view()).requests;
    const first = byId(s['first']!);
    expect(first).toMatchObject({ status: 'approved', sendCount: 2, decisionOn: today() });
    expect(first.communications.map((c: { direction: string }) => c.direction)).toEqual([
      'received',
      'sent',
      'received',
    ]);

    // Each send publishes the event for the NEICE adapter.
    const sent = await tenantQuery<{ event_name: string }>(
      t.pool,
      t.agencyId,
      `SELECT event_name FROM audit.outbox_event WHERE event_name = 'icpc.Request.Sent.v1' AND aggregate_id = $1`,
      [s['first']],
    );
    expect(sent).toHaveLength(2);
  });

  it('the worker closes it when the placement ends and can reopen it', async () => {
    const url1 = `/api/v1/icpc/requests/${s['first']}/transitions`;
    await api()
      .post(`${url1}/close`)
      .set(await cw())
      .send({})
      .expect(422);
    // Increment 180 (Form 100B): closing an approved placement records why supervision ended.
    await api()
      .post(`${url1}/close`)
      .set(await cw())
      .send({ reason: 'SYN: the placement ended.' })
      .expect(422);
    await api()
      .post(`${url1}/close`)
      .set(await cw())
      .send({ reason: 'SYN: the placement ended.', closureReason: 'custody-returned' })
      .expect(201);
    await api()
      .post(`${url1}/reopen`)
      .set(await cw())
      .send({})
      .expect(201);
    const first = (await view()).requests.find((r: { id: string }) => r.id === s['first']);
    expect(first).toMatchObject({ status: 'draft', reopenCount: 1, closedOn: null });
  });

  it('with the agency settings, the administrator completes the checklist; a denial gives the worker a review task (Q49)', async () => {
    const id = s['second']!;
    const tick = async (user: string, completedOn: string | null, expected: number) => {
      const version = await versionOf(id, user);
      return api()
        .put(`/api/v1/icpc/requests/${id}/checklist/case-plan`)
        .set({ ...(await as(user)), 'If-Match': String(version) })
        .send({ completedOn })
        .expect((r) => status(r, expected));
    };
    // The worker's draft loses a document before the agency changes who completes the checklist.
    await tick('caseworker', null, 200);
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'icpc.settings',
      payload: {
        ...ICPC_SETTINGS,
        version: ICPC_SETTINGS.version + 1,
        rules: [
          { id: 'checklist-by', when: [{ eq: 'checklist-by' }], then: { value: 'administrator' } },
          { id: 'denial-review', when: [{ eq: 'denial-review' }], then: { value: 'yes' } },
          { id: 'denial-review-days', when: [{ eq: 'denial-review-days' }], then: { value: 5 } },
        ],
      },
    });
    expect((await view()).checklistBy).toBe('administrator');
    await tick('caseworker', today(), 403);
    await api()
      .post(`/api/v1/icpc/requests/${id}/transitions/submit`)
      .set(await cw())
      .expect(201);
    // The administrator cannot send it until the checklist is complete, then completes it.
    s['pick'] = s['secondNumber']!;
    const [item] = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('compact'))
        .expect(200)
    ).body.filter((a: { title: string }) => a.title.includes(s['secondNumber']!));
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('compact'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve' })
      .expect(422);
    await tick('compact', today(), 200);
    await decide('compact', 'icpc.outgoing-review', 'approve');
    s['pick'] = '';
    await api()
      .post(`/api/v1/icpc/requests/${id}/decision`)
      .set(await as('compact'))
      .send({ outcome: 'denied', decisionOn: today(), note: 'SYN: the home study was not approved.' })
      .expect(201);
    const queue = async () =>
      (
        await api()
          .get('/api/v1/work/queue')
          .set(await cw())
          .expect(200)
      ).body;
    const titles = (groups: Record<string, { title: string }[]>) =>
      Object.entries(groups)
        .filter(([group]) => group !== 'done')
        .flatMap(([, items]) => items.map((i) => i.title));
    expect(titles((await queue()).groups)).toContain(
      `Review the case plan and placement plan after the ICPC denial · ${s['secondNumber']}`,
    );
    await api()
      .post(`/api/v1/icpc/requests/${id}/transitions/close`)
      .set(await cw())
      .send({ reason: 'SYN: another placement was chosen.' })
      .expect(201);
    expect(titles((await queue()).groups)).not.toContain(
      `Review the case plan and placement plan after the ICPC denial · ${s['secondNumber']}`,
    );
  });
});
