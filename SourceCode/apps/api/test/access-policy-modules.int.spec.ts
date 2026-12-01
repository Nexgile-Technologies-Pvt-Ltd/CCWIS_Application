import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { setHomeUnit, startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 135 (F2 part 2): the modules that read a service case through `ServiceCases.context()`
 * (court, finance) follow the one case read rule: oversight within the role's data scope, sealed
 * cases closed without `casework.sealed.read`, restricted cases only for the people on them.
 * Two counties with a team each; two managers with the case supervisor's grants. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const ADMIN: [string, string][] = [
  ['platform.session.read', 'read'],
  ['platform.org-unit.manage', 'use'],
];
const OVERSIGHT = ['casework.case.approve', 'casework.case.assign', 'finance.agreement.approve'];

describe.skipIf(!url)('Access policy in the case modules (increment 135)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const unit = async (name: string, level: string, parentId: string | null) =>
    (
      await api()
        .post('/api/v1/org-units')
        .set(await as('admin'))
        .send({ name, level, parentId })
        .expect(201)
    ).body.id as string;
  const home = async (user: string, orgUnitId: string) =>
    setHomeUnit(api, await as('admin'), t.users[user]!.id, orgUnitId);
  const views = () => [
    `/api/v1/court/cases/${s['case']}`,
    `/api/v1/finance/cases/${s['case']}/subsidy-payments`,
    `/api/v1/finance/cases/${s['case']}/purchase-authorizations`,
  ];
  /** The status of each case view for the user, with the refusal message when there is one. */
  const statuses = async (user: string) => {
    const out: string[] = [];
    for (const path of views()) {
      const res = await api()
        .get(path)
        .set(await as(user));
      out.push(res.status === 200 ? '200' : `${res.status} ${res.body.message as string}`);
    }
    return out;
  };
  const sql = (text: string, params: unknown[] = []) => tenantQuery(t.pool, t.agencyId, text, params);

  beforeAll(async () => {
    t = (await startTenant(
      {
        admin: ADMIN,
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        manager: ROLE_GRANTS['casesup']!,
      },
      {
        admin: ['admin'],
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
        managerA: ['manager'],
        managerB: ['manager'],
      },
      { productDefaults: true },
    )) as T;
    const state = await unit('SYN State', 'state', null);
    const region = await unit('SYN Region', 'region', state);
    const countyA = await unit('SYN County A', 'county', region);
    const countyB = await unit('SYN County B', 'county', region);
    const teamA = await unit('SYN Team A', 'unit', countyA);
    const teamB = await unit('SYN Team B', 'unit', countyB);
    await home('caseworker', teamA);
    await home('managerA', teamA);
    await home('managerB', teamB);

    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: ongoing services needed' })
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
    // Assigned to the caseworker, the case takes the worker's team (increment 133).
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    s['child'] = opened.child;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('oversight in court and finance follows the role scope', async () => {
    const all = ['200', '200', '200'];
    const notAssigned = Array(3).fill('403 This case is not assigned to you.');
    // Product default (agency scope): both managers oversee the case; another worker does not.
    expect(await statuses('managerA')).toEqual(all);
    expect(await statuses('managerB')).toEqual(all);
    expect(await statuses('otherWorker')).toEqual(notAssigned);
    // The agency limits the manager role's oversight to the manager's own team (configuration).
    await sql(
      `UPDATE authz.role_permission rp SET scope = 'unit'
         FROM authz.role r WHERE r.id = rp.role_id AND r.key = 'manager' AND rp.permission_key = ANY($1)`,
      [OVERSIGHT],
    );
    expect(await statuses('managerA')).toEqual(all);
    expect(await statuses('managerB')).toEqual(notAssigned);
    // The family worker and the case supervisor are not limited by scope.
    expect(await statuses('caseworker')).toEqual(all);
    expect(await statuses('supervisor')).toEqual(all);
  });

  it('a case from a restricted report is closed to oversight, open to its worker', async () => {
    await sql(
      `UPDATE intake.report SET restricted = true
         WHERE id = (SELECT report_id FROM casework.service_case WHERE id = $1)`,
      [s['case']],
    );
    expect(await statuses('managerA')).toEqual(Array(3).fill('403 This case is restricted.'));
    expect(await statuses('caseworker')).toEqual(['200', '200', '200']);
    await sql(
      `UPDATE intake.report SET restricted = false
         WHERE id = (SELECT report_id FROM casework.service_case WHERE id = $1)`,
      [s['case']],
    );
    expect(await statuses('managerA')).toEqual(['200', '200', '200']);
  });

  it('a sealed case is closed to read and write without casework.sealed.read', async () => {
    await sql('UPDATE casework.service_case SET sealed_at = now() WHERE id = $1', [s['case']]);
    const sealed = Array(3).fill('403 This case is sealed.');
    expect(await statuses('caseworker')).toEqual(sealed);
    expect(await statuses('managerA')).toEqual(sealed);
    const petition = await api()
      .post(`/api/v1/court/cases/${s['case']}/petitions`)
      .set(await as('caseworker'))
      .send({
        childPersonId: s['child'],
        type: 'cina',
        filedOn: new Date().toISOString().slice(0, 10),
        court: 'SYN Juvenile Court',
      })
      .expect(403);
    expect(petition.body.message).toBe('This case is sealed.');
  });
});
