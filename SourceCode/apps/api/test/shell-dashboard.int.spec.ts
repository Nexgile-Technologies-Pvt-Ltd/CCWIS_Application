import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { draftNeglectReport } from './removal-flow.js';
import { setHomeUnit, startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 157 (CJAMS application shell and dashboards, video 1 f0003, f0065, f0066, f0076): the
 * case lists carry the dashboard grid columns (head of household, intake received, accepted,
 * jurisdiction, end date, assignment type, intake number), the pending intake list says which
 * supervisor each report went to and starts its narrative, global search answers `available:
 * false` without the index, and the header settings carry the help desk and HELP links.
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const ADMIN: [string, string][] = [
  ['platform.session.read', 'read'],
  ['platform.org-unit.manage', 'use'],
];

describe.skipIf(!url)('Application shell and dashboards (increment 157)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const id = (u: string) => t.users[u]!.id;
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const view = async (report: string, who = 'intakeWorker') =>
    (
      await api()
        .get(`/api/v1/intake/reports/${report}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const headers = async (report: string, who: string) => ({
    ...(await as(who)),
    'If-Match': String((await view(report, who)).version),
  });
  const get = async (path: string, who: string) =>
    (
      await api()
        .get(`/api/v1/${path}`)
        .set(await as(who))
        .expect((r) => status(r, 200))
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        admin: ADMIN,
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      {
        admin: ['admin'],
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        otherSupervisor: ['casesup'],
        caseworker: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    const add = async (body: object) =>
      (
        await api()
          .post('/api/v1/org-units')
          .set(await as('admin'))
          .send(body)
          .expect(201)
      ).body.id as string;
    const state = await add({ name: 'SYN State', level: 'state', parentId: null });
    const region = await add({ name: 'SYN Region', level: 'region', parentId: state });
    const county = await add({ name: 'SYN Shellcounty', level: 'county', parentId: region });
    const team = await add({ name: 'SYN Shell Team', level: 'unit', parentId: county });
    for (const u of ['intakeWorker', 'supervisor', 'caseworker'])
      await setHomeUnit(api, await as('admin'), id(u), team);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('header settings: help desk and HELP links are configuration, empty by default', async () => {
    const settings = await get('work/ui-settings', 'caseworker');
    expect(settings.support).toEqual({ email: '', phone: '', hours: '' });
    expect(settings.helpLinks).toEqual([]);
  });

  it('global search without the index answers available false (the page falls back)', async () => {
    expect(await get('search?q=Shellfamily', 'caseworker')).toMatchObject({ hits: [], available: false });
  });

  it('pending intakes: who each went to and the start of the narrative; IR case grid columns', async () => {
    const { report, parent } = await draftNeglectReport(api, as, 'Shellfamily');
    const hohId = (await view(report)).participants.find(
      (p: { personId: string }) => p.personId === parent,
    ).id;
    const h1 = await headers(report, 'intakeWorker');
    await api()
      .put(`/api/v1/intake/reports/${report}/head-of-household`)
      .set(h1)
      .send({ participantId: hohId })
      .expect((r) => status(r, 200));
    const h2 = await headers(report, 'intakeWorker');
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(h2)
      .send({ supervisorId: id('otherSupervisor') })
      .expect((r) => status(r, 201));

    const pending = (await get('intake/reports?scope=pending', 'supervisor')) as Record<string, unknown>[];
    expect(pending.find((r) => r['id'] === report)).toMatchObject({
      sentToId: id('otherSupervisor'),
      sentTo: expect.any(String),
      headOfHousehold: 'Sasha Shellfamily',
      summary: 'SYN narrative: the child was left alone for two days.',
    });

    const decider = await headers(report, 'otherSupervisor');
    const decided = await api()
      .post(`/api/v1/intake/reports/${report}/decision`)
      .set(decider)
      .send({ decision: 'screen-in', pathway: 'ir' })
      .expect((r) => status(r, 201));
    const caseId = decided.body.investigationId as string;
    await api()
      .post(`/api/v1/investigation/cases/${caseId}/assign-team`)
      .set(await as('otherSupervisor'))
      .send({ workers: [{ userId: id('caseworker'), responsibility: 'family' }] })
      .expect((r) => status(r, 201));

    const reportNumber = (await view(report)).reportNumber as string;
    const mine = (await get('investigation/cases?scope=mine', 'caseworker')) as Record<string, unknown>[];
    const row = mine.find((c) => c['id'] === caseId);
    expect(row).toMatchObject({
      purpose: 'cps',
      reportNumber,
      headOfHousehold: 'Sasha Shellfamily',
      intakeReceivedAt: expect.any(String),
      acceptedAt: null,
      completedAt: null,
      jurisdiction: 'SYN Shellcounty',
    });
    // A decided report leaves the pending list.
    const after = (await get('intake/reports?scope=pending', 'supervisor')) as Record<string, unknown>[];
    expect(after.find((r) => r['id'] === report)).toBeUndefined();
  });

  it('service case grid columns: intake number, head of household, end date, assignment type', async () => {
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'face-to-face', purpose: 'request-for-services' })
        .expect(201)
    ).body.id as string;
    const ids: string[] = [];
    for (const [givenName, birthDate, roles] of [
      ['Robin', '2016-03-03', ['child']],
      ['Drew', '1986-04-04', ['parent']],
    ] as const) {
      const personId = (
        await api()
          .post('/api/v1/persons')
          .set(await as('intakeWorker'))
          .send({ givenName, familyName: 'Shellservice', birthDate })
          .expect(201)
      ).body.id as string;
      ids.push(personId);
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personId, roles, personRole: 'in-household' })
        .expect(201);
    }
    const parentPart = (await view(report)).participants.find(
      (p: { personId: string }) => p.personId === ids[1],
    );
    const h3 = await headers(report, 'intakeWorker');
    await api()
      .put(`/api/v1/intake/reports/${report}/head-of-household`)
      .set(h3)
      .send({ participantId: parentPart.id })
      .expect((r) => status(r, 200));
    const h4 = await headers(report, 'intakeWorker');
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(h4)
      .send({ narrative: 'SYN: the family asks for in-home support.' })
      .expect((r) => status(r, 200));
    const h5 = await headers(report, 'intakeWorker');
    await api()
      .put(`/api/v1/intake/reports/${report}/details`)
      .set(h5)
      .send({
        answers: {
          rfsTypes: ['in-home-services'],
          inHomeSubtypes: ['services-to-family-and-children'],
          basis: 'voluntary',
          servicesRequested: 'SYN: parenting support.',
        },
      })
      .expect((r) => status(r, 200));
    const h6 = await headers(report, 'intakeWorker');
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(h6)
      .send({ supervisorId: id('supervisor') })
      .expect((r) => status(r, 201));
    const h7 = await headers(report, 'supervisor');
    const caseId = (
      await api()
        .post(`/api/v1/intake/reports/${report}/decision`)
        .set(h7)
        .send({ decision: 'screen-in' })
        .expect((r) => status(r, 201))
    ).body.serviceCaseId as string;
    // ASSIGN CASE "TO BE ASSIGNED": the intake number and sub type are on the row.
    const toAssign = (await get('casework/cases?scope=to-be-assigned', 'supervisor')) as Record<
      string,
      unknown
    >[];
    expect(toAssign.find((c) => c['id'] === caseId)).toMatchObject({
      reportNumber: (await view(report)).reportNumber,
      assignmentType: 'supervisor',
    });
    await api()
      .post(`/api/v1/casework/cases/${caseId}/assign-team`)
      .set(await as('supervisor'))
      .send({
        workers: [{ userId: id('caseworker'), responsibility: 'family' }],
        programArea: 'in-home-services',
        subProgramArea: 'continuing-protective-services',
      })
      .expect((r) => status(r, 201));
    const mine = (await get('casework/cases?scope=mine', 'caseworker')) as Record<string, unknown>[];
    expect(mine.find((c) => c['id'] === caseId)).toMatchObject({
      programArea: 'in-home-services',
      subProgramArea: 'continuing-protective-services',
      headOfHousehold: 'Drew Shellservice',
      closedAt: null,
      assignmentType: 'family',
      // Increment 181 (CJAMS ASSIGN CASE columns): no child in care, no service log kept yet.
      placementStatus: 'not-in-placement',
      serviceLogStatus: 'none',
    });
    // The supervisor's team list holds the case too (the dashboard's one service list).
    const team = (await get('casework/cases?scope=team', 'supervisor')) as Record<string, unknown>[];
    expect(team.find((c) => c['id'] === caseId)).toMatchObject({ status: 'open', focus: expect.any(String) });
    // The case's county (increment 75): the children's county, none recorded here.
    expect(mine.find((c) => c['id'] === caseId)).toHaveProperty('jurisdiction');
  });
});
