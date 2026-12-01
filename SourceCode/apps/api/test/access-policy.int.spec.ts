import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setHomeUnit, startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 134 (F2): data scope and restricted reports. Two counties with a team each; a second
 * intake worker; a supervisor whose intake.report.read is limited to their unit. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const ADMIN: [string, string][] = [
  ['platform.session.read', 'read'],
  ['platform.org-unit.manage', 'use'],
];

describe.skipIf(!url)('Access policy (increment 134)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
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
  const newReport = async (user: string) =>
    (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as(user))
        .send({ channel: 'other' })
        .expect(201)
    ).body.id as string;
  const listed = async (user: string, scope: string) =>
    (
      await api()
        .get(`/api/v1/intake/reports?scope=${scope}`)
        .set(await as(user))
        .expect(200)
    ).body.map((r: { id: string }) => r.id) as string[];

  const ids: Record<string, string> = {};

  beforeAll(async () => {
    t = (await startTenant(
      {
        admin: ADMIN,
        intake: ROLE_GRANTS['intake']!,
        intakesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      {
        admin: ['admin'],
        intakeA: ['intake'],
        intakeB: ['intake'],
        supervisor: ['intakesup'],
        workerA: ['caseworker'],
        workerB: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    const state = await unit('SYN State', 'state', null);
    const region = await unit('SYN Region', 'region', state);
    const countyA = await unit('SYN County A', 'county', region);
    const countyB = await unit('SYN County B', 'county', region);
    ids['teamA'] = await unit('SYN Team A', 'unit', countyA);
    ids['teamB'] = await unit('SYN Team B', 'unit', countyB);
    await home('intakeA', ids['teamA']);
    await home('intakeB', ids['teamB']);
    await home('supervisor', ids['teamA']);
    await home('workerA', ids['teamA']);
    await home('workerB', ids['teamB']);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('a restricted report is hidden from other intake staff, shown to its worker and supervisors', async () => {
    const report = await newReport('intakeA');
    ids['restricted'] = report;
    const supervisor = await as('supervisor');
    // Increment 142: marking or lifting sends the report's version (If-Match), read just before.
    const restrict = async (user: string, body: object, expected: number) => {
      const auth = await as(user);
      const { version } = (await api().get(`/api/v1/intake/reports/${report}`).set(auth).expect(200)).body;
      return api()
        .post(`/api/v1/intake/reports/${report}/restricted`)
        .set({ ...auth, 'If-Match': String(version) })
        .send(body)
        .expect(expected);
    };
    // Only a supervisor marks it (F2-b), with a reason; the change is audited.
    await restrict('intakeA', { restricted: true, reason: 'SYN: a staff member is involved' }, 403);
    await restrict('supervisor', { restricted: true, reason: 'SYN' }, 422);
    await restrict('supervisor', { restricted: true, reason: 'SYN: a staff member is involved' }, 201);

    await api()
      .get(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeA'))
      .expect(200);
    await api().get(`/api/v1/intake/reports/${report}`).set(supervisor).expect(200);
    await api()
      .get(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeB'))
      .expect(403);
    expect(await listed('intakeB', 'recent')).not.toContain(report);
    expect(await listed('supervisor', 'recent')).toContain(report);

    // Lifted, everyone in scope sees it again.
    await restrict('supervisor', { restricted: false, reason: 'SYN: no longer needed' }, 201);
    await api()
      .get(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeB'))
      .expect(200);
    const audit = await tenantQuery<{ action: string }>(
      t.pool,
      t.agencyId,
      `SELECT action FROM audit.audit_event WHERE entity_id = $1 AND action LIKE 'intake.report-%restricted' ORDER BY occurred_at`,
      [report],
    );
    expect(audit.map((a) => a.action)).toEqual(['intake.report-restricted', 'intake.report-unrestricted']);
  });

  it('lists follow the role scope: unit scope sees its own team, agency scope sees all', async () => {
    const fromA = await newReport('intakeA');
    const fromB = await newReport('intakeB');
    // The product default is agency scope: the supervisor sees both teams' reports.
    expect(await listed('supervisor', 'recent')).toEqual(expect.arrayContaining([fromA, fromB]));
    // The agency limits the supervisor role's intake.report.read to the unit (configuration).
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE authz.role_permission rp SET scope = 'unit'
         FROM authz.role r WHERE r.id = rp.role_id AND r.key = 'intakesup' AND rp.permission_key = 'intake.report.read'`,
    );
    const seen = await listed('supervisor', 'recent');
    expect(seen).toContain(fromA);
    expect(seen).not.toContain(fromB);
    // A worker's own reports are always listed under "mine".
    expect(await listed('intakeB', 'mine')).toContain(fromB);
  });

  // Increment 138: assignment pickers follow the assigner's scope.
  it('a unit-scoped supervisor is offered only the workers in their team', async () => {
    const pick = async () =>
      (
        await api()
          .get('/api/v1/investigation/cases/assignees')
          .set(await as('supervisor'))
          .expect(200)
      ).body.map((u: { id: string }) => u.id) as string[];
    expect(await pick()).toEqual(expect.arrayContaining([t.users['workerA']!.id, t.users['workerB']!.id]));
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE authz.role_permission rp SET scope = 'unit'
         FROM authz.role r WHERE r.id = rp.role_id AND r.key = 'intakesup' AND rp.permission_key = 'investigation.case.assign'`,
    );
    const offered = await pick();
    expect(offered).toContain(t.users['workerA']!.id);
    expect(offered).not.toContain(t.users['workerB']!.id);
  });

  // Increment 141: the approval inbox follows the scope of workflow.approval.decide.
  it("a unit-scoped approver's inbox holds their team's items and those sent to them", async () => {
    const fromA = await newReport('intakeA');
    const fromB = await newReport('intakeB');
    const sentToSupervisor = await newReport('intakeB');
    for (const [report, assignedTo] of [
      [fromA, null],
      [fromB, null],
      [sentToSupervisor, t.users['supervisor']!.id],
    ] as const)
      await tenantQuery(
        t.pool,
        t.agencyId,
        `INSERT INTO workflow.approval_request (id, agency_id, subject_type, subject_id, record_type,
           record_id, kind, title, submitted_by, submitted_at, assigned_to, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, 'intake.report', $2, 'intake.report', $2, 'intake.screening',
           'Screening · SYN', $3, now(), $4, $3, $3)`,
        [t.agencyId, report, t.users['intakeA']!.id, assignedTo],
      );
    const inbox = async () =>
      (
        await api()
          .get('/api/v1/work/approvals')
          .set(await as('supervisor'))
          .expect(200)
      ).body as { id: string; link: string; version: number }[];
    const has = (rows: { link: string }[], report: string) => rows.some((r) => r.link.includes(report));
    // The product default (agency scope): every item.
    let rows = await inbox();
    expect([fromA, fromB, sentToSupervisor].every((r) => has(rows, r))).toBe(true);
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE authz.role_permission rp SET scope = 'unit'
         FROM authz.role r WHERE r.id = rp.role_id AND r.key = 'intakesup' AND rp.permission_key = 'workflow.approval.decide'`,
    );
    rows = await inbox();
    expect(has(rows, fromA)).toBe(true);
    expect(has(rows, fromB)).toBe(false);
    expect(has(rows, sentToSupervisor)).toBe(true);
    // Deciding an item outside the area is refused, whatever the client sends.
    const [outside] = await tenantQuery<{ id: string; version: number }>(
      t.pool,
      t.agencyId,
      `SELECT id, version FROM workflow.approval_request WHERE record_id = $1`,
      [fromB],
    );
    const refused = await api()
      .post(`/api/v1/work/approvals/${outside!.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(outside!.version))
      .send({ decision: 'return', note: 'SYN: outside the area' })
      .expect(403);
    expect(refused.body.message).toBe('This item is outside your area.');
  });
});
