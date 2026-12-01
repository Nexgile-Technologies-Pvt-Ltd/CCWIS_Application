import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 11 (model2.json `court`; data model §2.8): petitions, hearings, orders with the IV-E
 * findings, court timeframes as timers, legal custody without overlaps, termination of parental
 * rights locking the petition's hearings. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();
const dateAgo = (n: number) => daysAgo(n).slice(0, 10);

describe.skipIf(!url)('Court on a service case', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const court = async () =>
    (
      await api()
        .get(`/api/v1/court/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const timers = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body.timers.map((x: { label: string }) => x.label.split(' · ')[0]) as string[];
  const hearing = async (type: string, held: number) => {
    const id = (
      await api()
        .post(`/api/v1/court/petitions/${s['petition']}/hearings`)
        .set(await as('caseworker'))
        .send({ type, scheduledAt: daysAgo(held), judge: 'SYN Judge' })
        .expect(201)
    ).body.id as string;
    await api()
      .post(`/api/v1/court/hearings/${id}/outcome`)
      .set(await as('caseworker'))
      .send({ status: 'held', heldAt: daysAgo(held) })
      .expect(201);
    return id;
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    s['parent'] = opened.parent;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: court involvement expected' })
      .expect(201);
    const approvals = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const item = approvals.body.find((a: { kind: string }) => a.kind === 'investigation.case-request');
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve' })
      .expect(201);
    s['case'] = (
      await api()
        .get(inv)
        .set(await as('caseworker'))
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('petition: by the family worker, for a child of the case', async () => {
    const body = {
      childPersonId: s['child'],
      type: 'cina',
      filedOn: dateAgo(20),
      court: 'SYN Juvenile Court',
    };
    await api()
      .post(`/api/v1/court/cases/${s['case']}/petitions`)
      .set(await as('otherWorker'))
      .send(body)
      .expect(403);
    const notChild = await api()
      .post(`/api/v1/court/cases/${s['case']}/petitions`)
      .set(await as('caseworker'))
      .send({ ...body, childPersonId: s['parent'] })
      .expect(422);
    expect(notChild.body.details[0].code).toBe('NOT_A_CHILD');
    s['petition'] = (
      await api()
        .post(`/api/v1/court/cases/${s['case']}/petitions`)
        .set(await as('caseworker'))
        .send({ ...body, docketNumber: 'SYN-JV-26-001' })
        .expect(201)
    ).body.id;
    await api()
      .get(`/api/v1/court/cases/${s['case']}`)
      .set(await as('otherWorker'))
      .expect(403);
  });

  it('shelter care: the order needs a held hearing; no reasonable efforts must be acknowledged', async () => {
    const id = (
      await api()
        .post(`/api/v1/court/petitions/${s['petition']}/hearings`)
        .set(await as('caseworker'))
        .send({ type: 'shelter', scheduledAt: daysAgo(20) })
        .expect(201)
    ).body.id as string;
    const order = {
      orderedOn: dateAgo(20),
      type: 'shelter-care',
      contraryToWelfare: true,
      reasonableEffortsPrevent: false,
    };
    await api()
      .post(`/api/v1/court/hearings/${id}/order`)
      .set(await as('caseworker'))
      .send(order)
      .expect(422);
    await api()
      .post(`/api/v1/court/hearings/${id}/outcome`)
      .set(await as('caseworker'))
      .send({ status: 'held', heldAt: daysAgo(20) })
      .expect(201);
    expect(await timers()).toContain('Adjudicatory hearing due');
    const warn = await api()
      .post(`/api/v1/court/hearings/${id}/order`)
      .set(await as('caseworker'))
      .send(order)
      .expect(422);
    expect(warn.body.details[0].code).toBe('ACKNOWLEDGE_NO_EFFORTS');
    await api()
      .post(`/api/v1/court/hearings/${id}/order`)
      .set(await as('caseworker'))
      .send({ ...order, noEffortsAcknowledged: true })
      .expect(201);
    await api()
      .post(`/api/v1/court/hearings/${id}/order`)
      .set(await as('caseworker'))
      .send({ ...order, noEffortsAcknowledged: true })
      .expect(422);
  });

  it('adjudication satisfies its timer; disposition starts the permanency and finding timers', async () => {
    await hearing('adjudicatory', 10);
    expect(await timers()).not.toContain('Adjudicatory hearing due');
    const disposition = await hearing('disposition', 5);
    await api()
      .post(`/api/v1/court/hearings/${disposition}/order`)
      .set(await as('caseworker'))
      .send({
        orderedOn: dateAgo(5),
        type: 'disposition',
        reasonableEffortsPermanency: true,
        bestInterest: true,
        permanencyGoal: 'reunification',
        qrtpDecision: 'disapproved',
      })
      .expect(201);
    expect((await timers()).sort()).toEqual([
      'Finding of reasonable efforts to finalise the permanency plan due',
      'Move the child out of the QRTP',
      'Permanency hearing due',
    ]);
  });

  it('legal custody: a later period ends the open one; overlaps are refused', async () => {
    const url = `/api/v1/court/cases/${s['case']}/custody`;
    await api()
      .post(url)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], custodian: 'agency', fromOn: dateAgo(20) })
      .expect(201);
    await api()
      .post(url)
      .set(await as('caseworker'))
      .send({
        childPersonId: s['child'],
        custodian: 'relative',
        custodianName: 'SYN Aunt',
        fromOn: dateAgo(2),
      })
      .expect(201);
    const overlap = await api()
      .post(url)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], custodian: 'guardian', fromOn: dateAgo(10), toOn: dateAgo(8) })
      .expect(422);
    expect(overlap.body.details[0].code).toBe('OVERLAP');
    const c = await court();
    expect(c.custody.map((x: { custodian: string; toOn: string | null }) => [x.custodian, x.toOn])).toEqual([
      ['relative', null],
      ['agency', dateAgo(2)],
    ]);
  });

  it('termination of parental rights locks the petition’s hearings', async () => {
    await api()
      .post(`/api/v1/court/cases/${s['case']}/parental-rights`)
      .set(await as('caseworker'))
      .send({
        childPersonId: s['child'],
        parentPersonId: s['child'],
        status: 'terminated',
        effectiveOn: dateAgo(1),
      })
      .expect(422);
    await api()
      .post(`/api/v1/court/cases/${s['case']}/parental-rights`)
      .set(await as('caseworker'))
      .send({
        childPersonId: s['child'],
        parentPersonId: s['parent'],
        status: 'terminated',
        effectiveOn: dateAgo(1),
      })
      .expect(201);
    // ADP3-43: the TPR hearing's update schedules the adoption hearing on the same petition.
    const tpr = (
      await api()
        .post(`/api/v1/court/petitions/${s['petition']}/hearings`)
        .set(await as('caseworker'))
        .send({ type: 'tpr', scheduledAt: daysAgo(2), judge: 'SYN Judge' })
        .expect(201)
    ).body.id as string;
    await api()
      .post(`/api/v1/court/hearings/${tpr}/outcome`)
      .set(await as('caseworker'))
      .send({
        status: 'held',
        heldAt: daysAgo(2),
        nextHearing: { scheduledAt: daysAgo(1), type: 'adoption' },
      })
      .expect(201);
    await api()
      .post(`/api/v1/court/hearings/${tpr}/order`)
      .set(await as('caseworker'))
      .send({ orderedOn: dateAgo(2), type: 'tpr-granted', bestInterest: true, permanencyGoal: 'adoption' })
      .expect(201);
    await api()
      .post(`/api/v1/court/petitions/${s['petition']}/hearings`)
      .set(await as('caseworker'))
      .send({ type: 'review', scheduledAt: new Date().toISOString() })
      .expect(422);
    let c = await court();
    expect(c.petitions[0]).toMatchObject({ locked: true, docketNumber: 'SYN-JV-26-001' });
    expect(c.petitions[0].hearings).toHaveLength(5);
    expect(c.parentalRights[0]).toMatchObject({ status: 'terminated' });
    // Increment 287 (found by the adoption live walk): the termination locks the hearings up to the
    // TPR hearing; the adoption hearing scheduled after it is concluded as the video shows.
    type H = { id: string; type: string; locked: boolean };
    const hearings = () => (c.petitions[0].hearings as H[]).map((h) => [h.type, h.locked]);
    expect(hearings()).toContainEqual(['tpr', true]);
    expect(hearings()).toContainEqual(['adoption', false]);
    const adoption = (c.petitions[0].hearings as H[]).find((h) => h.type === 'adoption')!.id;
    await api()
      .post(`/api/v1/court/hearings/${adoption}/outcome`)
      .set(await as('caseworker'))
      .send({ status: 'held', heldAt: daysAgo(1) })
      .expect(201);
    c = await court();
    expect(c.petitions[0].hearings.find((h: H) => h.id === adoption)).toMatchObject({ status: 'held' });
  });
});
