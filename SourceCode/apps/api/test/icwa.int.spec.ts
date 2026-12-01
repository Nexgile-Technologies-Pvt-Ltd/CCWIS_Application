import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { mifpaEarlyNotice } from './icwa-mifpa-flow.js';
import { shareRecordsWithTribe } from './icwa-records-flow.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 16 (25 CFR 23; MN RFP FR5): ICWA inquiry, tribal affiliation, a determination the
 * supervisor confirms, notices to tribes, the BIA and parents, and the court notice gate.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const DAY = 86_400_000;
const chicago = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d);
const daysBefore = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - n * DAY).toISOString().slice(0, 10);

describe.skipIf(!url)('ICWA', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const view = async () =>
    (
      await api()
        .get(`/api/v1/icwa/children/${s['child']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const approve = async (who: string, kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(who))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(who))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve' })
      .expect(201);
  };
  const hearing = async (type: string) =>
    (
      await api()
        .post(`/api/v1/court/petitions/${s['petition']}/hearings`)
        .set(await as('caseworker'))
        .send({ type, scheduledAt: new Date(Date.now() - 2 * DAY).toISOString() })
        .expect(201)
    ).body.id as string;
  const held = async (id: string) =>
    api()
      .post(`/api/v1/court/hearings/${id}/outcome`)
      .set(await as('caseworker'))
      .send({ status: 'held', heldAt: new Date(Date.now() - 2 * DAY).toISOString() });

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
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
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
    await approve('supervisor', 'investigation.case-request');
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
    s['petition'] = (
      await api()
        .post(`/api/v1/court/cases/${s['case']}/petitions`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          type: 'cina',
          filedOn: chicago(new Date(Date.now() - 3 * DAY)),
          court: 'SYN Court',
        })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('inquiry and affiliation: answers create reason to know; a changed affiliation needs a reason', async () => {
    const today = chicago(new Date());
    const bad = await api()
      .post(`/api/v1/icwa/children/${s['child']}/inquiries`)
      .set(await as('caseworker'))
      .send({ askedOn: today, respondent: 'parent', response: 'maybe' })
      .expect(422);
    expect(bad.body.details[0].code).toBe('UNKNOWN_CODE');
    expect((await view()).reasonToKnow).toBe(false);
    await api()
      .post(`/api/v1/icwa/children/${s['child']}/inquiries`)
      .set(await as('caseworker'))
      .send({
        caseId: s['case'],
        askedOn: today,
        respondent: 'parent',
        response: 'reason-to-know',
        tribesNamed: ['syn-tribe-a'],
      })
      .expect(201);
    expect((await view()).reasonToKnow).toBe(true);
    // Increment 25 (Q16-3): the ICWA badge on the case and in the case list.
    const sc = await api()
      .get(`/api/v1/casework/cases/${s['case']}`)
      .set(await as('caseworker'))
      .expect(200);
    expect(sc.body.icwa).toBe(true);
    const rows = await api()
      .get('/api/v1/casework/cases?scope=mine')
      .set(await as('caseworker'))
      .expect(200);
    expect(rows.body.find((r: { id: string }) => r.id === s['case']).icwa).toBe(true);
    const body = {
      tribe: 'syn-tribe-a',
      status: 'claimed',
      source: 'SYN: parent at inquiry',
      effectiveOn: today,
    };
    await api()
      .post(`/api/v1/icwa/children/${s['child']}/affiliations`)
      .set(await as('caseworker'))
      .send(body)
      .expect(201);
    const noReason = await api()
      .post(`/api/v1/icwa/children/${s['child']}/affiliations`)
      .set(await as('caseworker'))
      .send({ ...body, status: 'member' })
      .expect(422);
    expect(noReason.body.details[0].code).toBe('REASON_REQUIRED');
    await api()
      .post(`/api/v1/icwa/children/${s['child']}/affiliations`)
      .set(await as('caseworker'))
      .send({ ...body, status: 'member', reason: 'SYN: tribe confirmed enrolment' })
      .expect(201);
    const v = await view();
    expect(
      v.affiliations.map((a: { status: string; endedOn: string | null }) => [a.status, a.endedOn !== null]),
    ).toEqual([
      ['member', false],
      ['claimed', true],
    ]);
  });

  it('the determination is provisional until the supervisor confirms it', async () => {
    const d = (
      await api()
        .post(`/api/v1/icwa/children/${s['child']}/determinations`)
        .set(await as('caseworker'))
        .send({
          applies: true,
          tribe: 'syn-tribe-a',
          basis: 'SYN: enrolled member',
          determinedOn: chicago(new Date()),
        })
        .expect(201)
    ).body;
    expect((await view()).determination).toMatchObject({ status: 'provisional', applies: true });
    await api()
      .post(`/api/v1/icwa/determinations/${d.id}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    await approve('supervisor', 'icwa.determination');
    expect((await view()).determination).toMatchObject({
      status: 'confirmed',
      applies: true,
      tribe: 'syn-tribe-a',
    });
  });

  it('a gated hearing waits for notice sent at least 10 days before; shelter care does not', async () => {
    const shelter = await hearing('shelter');
    expect((await held(shelter)).status).toBe(201);
    const adjudication = await hearing('adjudicatory');
    const blocked = await held(adjudication);
    expect(blocked.status).toBe(422);
    expect(blocked.body.details[0].code).toBe('ICWA_NOTICE');
    const hearingOn = chicago(new Date(Date.now() - 2 * DAY));
    const late = (
      await api()
        .post(`/api/v1/icwa/children/${s['child']}/notices`)
        .set(await as('caseworker'))
        .send({ caseId: s['case'], hearingId: adjudication, hearingOn })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/icwa/notices/${late}/send`)
      .set(await as('caseworker'))
      .send({ sentOn: daysBefore(hearingOn, 5), method: 'registered-mail' })
      .expect(201);
    expect((await held(adjudication)).status).toBe(422);
    const timely = (
      await api()
        .post(`/api/v1/icwa/children/${s['child']}/notices`)
        .set(await as('caseworker'))
        .send({ caseId: s['case'], hearingId: adjudication, hearingOn })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/icwa/notices/${timely}/send`)
      .set(await as('caseworker'))
      .send({ sentOn: daysBefore(hearingOn, 12), method: 'certified-mail' })
      .expect(201);
    expect((await held(adjudication)).status).toBe(201);
    const v = await view();
    const notice = v.notices.find((n: { id: string }) => n.id === timely);
    expect(notice.recipients.map((r: { kind: string }) => r.kind).sort()).toEqual(['bia', 'parent', 'tribe']);
    const tribe = notice.recipients.find((r: { kind: string }) => r.kind === 'tribe');
    // Increment 132 (F4 phase 1): a stale version is a 409.
    const ifMatch = async (v: number) => ({ ...(await as('caseworker')), 'If-Match': String(v) });
    await api()
      .put(`/api/v1/icwa/recipients/${tribe.id}`)
      .set(await ifMatch(tribe.version + 1))
      .send({})
      .expect(409);
    await api()
      .put(`/api/v1/icwa/recipients/${tribe.id}`)
      .set(await ifMatch(tribe.version))
      .send({
        receivedOn: daysBefore(hearingOn, 10),
        response: 'will-intervene',
        respondedOn: daysBefore(hearingOn, 4),
      })
      .expect(200);
    const after = (await view()).notices.find((n: { id: string }) => n.id === timely);
    expect(after.recipients.find((r: { kind: string }) => r.kind === 'tribe')).toMatchObject({
      response: 'will-intervene',
    });
  });
  it('the notice period can count from the tribes’ receipt instead (increment 24, Q16-1)', async () => {
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'icwa.gated-hearings',
      payload: {
        key: 'icwa.gated-hearings',
        version: 3,
        hitPolicy: 'FIRST',
        inputs: ['hearingType'],
        outputs: ['gated', 'noticeDays', 'countFrom'],
        rules: [
          {
            id: 'disposition',
            when: [{ eq: 'disposition' }],
            then: { gated: true, noticeDays: 10, countFrom: 'received' },
          },
          { id: 'other', when: [{ any: true }], then: { gated: false, noticeDays: 0, countFrom: 'sent' } },
        ],
      },
    });
    const at = new Date(Date.now() - 3 * DAY);
    const hearingOn = chicago(at);
    const disposition = (
      await api()
        .post(`/api/v1/court/petitions/${s['petition']}/hearings`)
        .set(await as('caseworker'))
        .send({ type: 'disposition', scheduledAt: at.toISOString() })
        .expect(201)
    ).body.id as string;
    const notice = (
      await api()
        .post(`/api/v1/icwa/children/${s['child']}/notices`)
        .set(await as('caseworker'))
        .send({ caseId: s['case'], hearingId: disposition, hearingOn })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/icwa/notices/${notice}/send`)
      .set(await as('caseworker'))
      .send({ sentOn: daysBefore(hearingOn, 12), method: 'certified-mail' })
      .expect(201);
    const tribe = async () =>
      (await view()).notices
        .find((n: { id: string }) => n.id === notice)
        .recipients.find((r: { kind: string }) => r.kind === 'tribe');
    const receive = async (days: number) => {
      const { id, version } = await tribe(); // the save returns only the id: read the version back
      return api()
        .put(`/api/v1/icwa/recipients/${id}`)
        .set({ ...(await as('caseworker')), 'If-Match': String(version) })
        .send({ receivedOn: daysBefore(hearingOn, days) })
        .expect(200);
    };
    const outcome = async () =>
      api()
        .post(`/api/v1/court/hearings/${disposition}/outcome`)
        .set(await as('caseworker'))
        .send({ status: 'held', heldAt: at.toISOString() });
    await receive(5);
    expect((await outcome()).status).toBe(422);
    await receive(11);
    expect((await outcome()).status).toBe(201);
  });

  it('transfer of jurisdiction: findings decide which outcomes are possible (increment 22)', async () => {
    const today = chicago(new Date());
    const url = `/api/v1/icwa/children/${s['child']}/transfers`;
    const request = {
      caseId: s['case'],
      tribe: 'syn-tribe-a',
      requestedBy: 'tribe',
      requestedOn: daysBefore(today, 3),
      requestMethod: 'oral-on-record',
    };
    await api()
      .post(url)
      .set(await as('caseworker'))
      .send({ ...request, tribe: 'not-a-tribe' })
      .expect(422);
    await api()
      .post(url)
      .set(await as('caseworker'))
      .send({ ...request, caseId: '0199c000-0000-7000-8000-000000000999' })
      .expect(404);
    const { id, version } = (
      await api()
        .post(url)
        .set(await as('caseworker'))
        .send(request)
        .expect(201)
    ).body as { id: string; version: number };
    const caseworkerAt = async (v: number) => ({ ...(await as('caseworker')), 'If-Match': String(v) });
    await api()
      .post(url)
      .set(await as('caseworker'))
      .send(request)
      .expect(422);
    const outcome = async (o: string, status: number) =>
      api()
        .post(`/api/v1/icwa/transfers/${id}/outcome`)
        .set(await as('caseworker'))
        .send({ outcome: o, outcomeOn: today })
        .expect(status);
    await outcome('transferred', 422);
    // Minnesota (260.763 subd. 5, increment 79): good cause to deny only on a listed ground.
    for (const body of [{ goodCauseToDeny: true }, { goodCauseToDeny: true, goodCauseReason: 'distance' }])
      await api()
        .put(`/api/v1/icwa/transfers/${id}/findings`)
        .set(await caseworkerAt(version))
        .send({ findingsOn: daysBefore(today, 1), ...body })
        .expect(422);
    await api()
      .put(`/api/v1/icwa/transfers/${id}/findings`)
      .set(await caseworkerAt(version))
      .send({
        findingsOn: daysBefore(today, 1),
        goodCauseToDeny: false,
        objectedBy: 'SYN parent',
        objection: 'SYN: the parent prefers the state court.',
        note: 'SYN: objection heard; no good cause to deny.',
      })
      .expect(200);
    await outcome('denied', 422);
    await outcome('transferred', 201);
    await outcome('withdrawn', 422);
    const [row] = (
      await api()
        .get(url)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(row).toMatchObject({
      status: 'decided',
      outcome: 'transferred',
      goodCauseToDeny: false,
      objectedBy: 'SYN parent',
      requestMethod: 'oral-on-record',
    });
    await shareRecordsWithTribe({ api, as, approve, childId: s['child']!, caseId: s['case']!, today });
    await mifpaEarlyNotice({ api, as, childId: s['child']!, caseId: s['case']! });
  });
});
