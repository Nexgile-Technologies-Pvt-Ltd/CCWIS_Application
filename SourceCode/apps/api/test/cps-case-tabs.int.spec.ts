import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { setHomeUnit, startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 152 (CJAMS CPS-IR case tabs, v1 f0081, f1756): the ASSIGNMENTS grid columns (Local
 * Department, Unit, Assigned By), and the Child removal, Court and Services tabs that show the
 * connected service case: the investigation worker reads its removals and its court record while
 * the investigation is open (Q8-6), without recording rights. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Assignment = {
  userId: string;
  userName: string;
  assignedBy: string;
  assignedByName: string;
  unit: string | null;
  localDepartment: string | null;
};
const ADMIN: [string, string][] = [
  ['platform.session.read', 'read'],
  ['platform.org-unit.manage', 'use'],
];

describe.skipIf(!url)('CPS case tabs: assignments, child removal, court, services', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const id = (u: string) => t.users[u]!.id;
  const s: Record<string, string> = {};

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
        investigator: ['caseworker'],
        familyWorker: ['caseworker'],
        otherWorker: ['caseworker'],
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
    const county = await add({ name: 'SYN County', level: 'county', parentId: region });
    const team = await add({ name: 'SYN Family Team', level: 'unit', parentId: county });
    await setHomeUnit(api, await as('admin'), id('investigator'), team);

    const opened = await screenedInNeglectReport(api, as, id('investigator'));
    s['child'] = opened.child;
    s['inv'] = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${s['inv']}/transitions/accept`)
      .set(await as('investigator'))
      .expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('assignments: local department, unit and who assigned (CJAMS ASSIGNMENTS grid)', async () => {
    const view = await api()
      .get(s['inv']!)
      .set(await as('investigator'))
      .expect(200);
    const mine = (view.body.assignments as Assignment[]).find((a) => a.userId === id('investigator'));
    expect(mine).toMatchObject({
      localDepartment: 'SYN County',
      unit: 'SYN Family Team',
      assignedBy: id('supervisor'),
    });
    expect(mine?.assignedByName).toBeTruthy();
    expect(mine?.assignedByName).not.toBe('System');
  });

  it('no service case yet: the CPS case says so; the connection request opens one', async () => {
    const before = await api()
      .get(s['inv']!)
      .set(await as('investigator'))
      .expect(200);
    expect(before.body.connectedServiceCase).toBeNull();
    await api()
      .post(`${s['inv']}/requests`)
      .set(await as('investigator'))
      .send({ kind: 'service-connection', note: 'SYN: removal likely' })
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
        .get(s['inv']!)
        .set(await as('investigator'))
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: id('familyWorker') })
      .expect(201);
  });

  it('the investigation worker reads the connected case (removals, plan) and its court record', async () => {
    const sc = await api()
      .get(`/api/v1/casework/cases/${s['case']}`)
      .set(await as('investigator'))
      .expect(200);
    expect(sc.body.isFamilyWorker).toBe(false);
    expect(Array.isArray(sc.body.removals)).toBe(true);
    const court = await api()
      .get(`/api/v1/court/cases/${s['case']}`)
      .set(await as('investigator'))
      .expect(200);
    expect(court.body.canRecord).toBe(false);
    // Reading is not recording: the family worker and supervisor record court information.
    await api()
      .post(`/api/v1/court/cases/${s['case']}/petitions`)
      .set(await as('investigator'))
      .send({ childPersonId: s['child'], type: 'cina', filedOn: '2026-10-01', court: 'SYN Juvenile Court' })
      .expect(403);
    // A worker with no part in the case or its investigation reads neither.
    await api()
      .get(`/api/v1/court/cases/${s['case']}`)
      .set(await as('otherWorker'))
      .expect(403);
    const familyCourt = await api()
      .get(`/api/v1/court/cases/${s['case']}`)
      .set(await as('familyWorker'))
      .expect(200);
    expect(familyCourt.body.canRecord).toBe(true);
  });
});
