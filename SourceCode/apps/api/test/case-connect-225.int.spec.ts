import { randomUUID } from 'node:crypto';
import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 225 (OOH-D-1, 2, 5; Q-1, Q-10): Case Connect from the CPS case header. The worker sends
 * the request without a note; the supervisor chooses a new or an existing service case on the case
 * (the review links there), which approves the request and returns the case for Assign Service
 * Case. Only an accepted Unsafe safety assessment meets the precondition when an agency makes it
 * blocking. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Increment 225: Case Connect action and assignment on approval', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const inv = () => `/api/v1/investigation/cases/${s['inv']}`;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id, 'Oakridge');
    Object.assign(s, { inv: opened.investigationId, child: opened.child, parent: opened.parent });
    await api()
      .post(`${inv()}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('the worker sends Case Connect without a note; the review links to the case dialog', async () => {
    const before = (
      await api()
        .get(`${inv()}/case-connect`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    // Q-1: the product default does not block, and the dialog says no Unsafe assessment exists.
    expect(before).toMatchObject({
      connected: null,
      request: null,
      unsafeAssessment: false,
      blocking: false,
    });
    // The other requests still need a reason.
    await api()
      .post(`${inv()}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'overdue-reason' })
      .expect(422);
    await api()
      .post(`${inv()}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection' })
      .expect(201);
    const mine = (
      await api()
        .get(`${inv()}/case-connect`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(mine.request).toMatchObject({ mine: true, existingCaseId: null, note: '' });
    s['request'] = mine.request.id;
    const theirs = (
      await api()
        .get(`${inv()}/case-connect`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(theirs.request).toMatchObject({ id: s['request'], mine: false });
    const queue = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200)
    ).body as { kind: string; link: string; event: string; summary: string }[];
    const item = queue.find((a) => a.kind === 'investigation.case-request');
    expect(item).toMatchObject({
      link: `/app/investigation/cases/${s['inv']}?connect=${s['request']}`,
      event: 'Case connect review',
      summary: 'Request to open a service case.',
    });
  });

  it('only a supervisor decides it, and only for a case of the family', async () => {
    await api()
      .post(`${inv()}/requests/${s['request']}/connect`)
      .set(await as('caseworker'))
      .send({ existingCaseId: null })
      .expect(403);
    const wrong = await api()
      .post(`${inv()}/requests/${s['request']}/connect`)
      .set(await as('supervisor'))
      .send({ existingCaseId: randomUUID() })
      .expect(422);
    expect(wrong.body.details[0].code).toBe('NOT_FAMILY_CASE');
    await api()
      .post(`${inv()}/requests/${randomUUID()}/connect`)
      .set(await as('supervisor'))
      .send({})
      .expect(404);
  });

  it('Finish creates the service case and returns it for Assign Service Case (Q-10)', async () => {
    const result = (
      await api()
        .post(`${inv()}/requests/${s['request']}/connect`)
        .set(await as('supervisor'))
        .send({ existingCaseId: null })
        .expect(201)
    ).body;
    expect(result).toMatchObject({ created: true, awaitingAssignment: true });
    expect(result.caseNumber).toEqual(expect.any(String));
    s['serviceCase'] = result.serviceCaseId;
    // The queue item is closed with the decision, and a second decision is refused.
    const queue = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200)
    ).body as { kind: string }[];
    expect(queue.some((a) => a.kind === 'investigation.case-request')).toBe(false);
    await api()
      .post(`${inv()}/requests/${s['request']}/connect`)
      .set(await as('supervisor'))
      .send({})
      .expect(422);
    const view = (
      await api()
        .get(inv())
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(view.connectedServiceCase.id).toBe(s['serviceCase']);
    expect(view.requests.find((r: { id: string }) => r.id === s['request']).status).toBe('approved');
    const status = (
      await api()
        .get(`${inv()}/case-connect`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(status).toMatchObject({ connected: { id: s['serviceCase'] }, request: null, familyCases: [] });
    // Assign Service Case opens for it; the report's people join the case (the same person records,
    // so their address, contacts and employment carry over), inactive until a program assignment
    // is added (increment 143 setting: a service case's people do not start active).
    const options = (
      await api()
        .get(`/api/v1/casework/cases/${s['serviceCase']}/assign-options`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(options).toMatchObject({ caseNumber: result.caseNumber, awaitingAssignment: true });
    const programs = (
      await api()
        .get(
          `/api/v1/person/program-assignments?recordType=casework.service-case&recordId=${s['serviceCase']}`,
        )
        .set(await as('supervisor'))
        .expect(200)
    ).body as { personId: string }[];
    expect(programs).toEqual([]);
    const sc = (
      await api()
        .get(`/api/v1/casework/cases/${s['serviceCase']}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body as { members: { personId: string }[] };
    expect(new Set(sc.members.map((m) => m.personId))).toEqual(new Set([s['child'], s['parent']]));
  });

  it('an agency that blocks needs an accepted Unsafe safety assessment (Q-1)', async () => {
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'investigation.case-connect-prerequisites',
      payload: {
        key: 'investigation.case-connect-prerequisites',
        version: 2,
        hitPolicy: 'FIRST',
        inputs: ['check'],
        outputs: ['blocking'],
        rules: [
          { id: 'unsafe-safe-c', when: [{ eq: 'unsafe-safe-c' }], then: { blocking: true } },
          { id: 'other', when: [{ any: true }], then: { blocking: false } },
        ],
      },
    });
    const second = await screenedInNeglectReport(api, as, t.users['caseworker']!.id, 'Fernhill');
    const secondUrl = `/api/v1/investigation/cases/${second.investigationId}`;
    await api()
      .post(`${secondUrl}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    const status = (
      await api()
        .get(`${secondUrl}/case-connect`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(status).toMatchObject({ blocking: true, unsafeAssessment: false, connected: null });
    const refused = await api()
      .post(`${secondUrl}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection' })
      .expect(422);
    expect(refused.body.message).toMatch(/accepted by the supervisor/);
  });
});
