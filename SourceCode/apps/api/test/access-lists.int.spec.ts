import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { placeChild } from './ive-records-flow.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { setHomeUnit, startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 139: agency-wide lists (finance) and the child-keyed (ICWA) and determination-keyed
 * (IV-E) reads follow the case read rule of increment 135: the role's data scope against the case's
 * unit, sealed cases closed without `casework.sealed.read`, restricted cases only for the people on
 * them. Two counties with a team each; one service case in team A. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const DAY = 86_400_000;
const ADMIN: [string, string][] = [
  ['platform.session.read', 'read'],
  ['platform.org-unit.manage', 'use'],
];

describe.skipIf(!url)('Access policy in lists, ICWA and IV-E (increment 139)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const sql = <R extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params: unknown[] = [],
  ) => tenantQuery<R>(t.pool, t.agencyId, text, params);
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
  /** Limits the role's permissions to the user's own team (agency configuration). */
  const unitScope = (role: string, keys: string[]) =>
    sql(
      `UPDATE authz.role_permission rp SET scope = 'unit'
         FROM authz.role r WHERE r.id = rp.role_id AND r.key = $1 AND rp.permission_key = ANY($2)`,
      [role, keys],
    );
  const restrict = (on: boolean) =>
    sql(
      `UPDATE intake.report SET restricted = $2
         WHERE id = (SELECT report_id FROM casework.service_case WHERE id = $1)`,
      [s['case'], on],
    );
  /** The receivable notes the user sees in the finance receivables list. */
  const receivables = async (user: string) =>
    (
      await api()
        .get('/api/v1/finance/receivables')
        .set(await as(user))
        .expect(200)
    ).body.receivables
      .map((r: { note: string }) => r.note)
      .filter((n: string) => n.startsWith('SYN list'))
      .sort();
  const icwa = async (user: string) => {
    const res = await api()
      .get(`/api/v1/icwa/children/${s['child']}`)
      .set(await as(user));
    return res.status === 200 ? '200' : `${res.status} ${res.body.message as string}`;
  };
  const ive = async (user: string) => {
    const res = await api()
      .get(`/api/v1/eligibility/determinations/${s['ive']}`)
      .set(await as(user));
    return res.status === 200 ? '200' : `${res.status} ${res.body.message as string}`;
  };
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
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        admin: ADMIN,
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        ivesup: ROLE_GRANTS['ivesup']!,
        finworker: ROLE_GRANTS['finworker']!,
        manager: ROLE_GRANTS['casesup']!,
      },
      {
        admin: ['admin'],
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
        director: ['director'],
        ivesupA: ['ivesup'],
        ivesupB: ['ivesup'],
        finA: ['finworker'],
        finB: ['finworker'],
        managerA: ['manager'],
        managerB: ['manager'],
      },
      { productDefaults: true },
    )) as T;
    const state = await unit('SYN State', 'state', null);
    const countyA = await unit('SYN County A', 'county', state);
    const countyB = await unit('SYN County B', 'county', state);
    const teamA = await unit('SYN Team A', 'unit', countyA);
    const teamB = await unit('SYN Team B', 'unit', countyB);
    for (const u of ['caseworker', 'managerA', 'ivesupA', 'finA']) await home(u, teamA);
    for (const u of ['managerB', 'ivesupB', 'finB']) await home(u, teamB);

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
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(201);
    await approve('supervisor', 'investigation.case-request');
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
    const removal = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          removedAt: new Date(Date.now() - 2 * DAY).toISOString(),
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the child was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/casework/removals/${removal}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    // The approved removal and placement open the IV-E determination of the case (increment 188).
    await approve('director', 'casework.removal');
    await sql(
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-AL', 'SYN Foster Home Lists', 'foster-home', 'licensed', 2, $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    await placeChild({ api, as, approve, removal, startAt: new Date(Date.now() - 2 * DAY).toISOString() });
    const [det] = await sql<{ id: string }>(
      'SELECT id FROM eligibility.ive_determination WHERE case_id = $1',
      [s['case']],
    );
    s['ive'] = det!.id;
    // Two receivables: one tied to the case, one to a provider only (no case).
    for (const [caseId, note] of [
      [s['case'], 'SYN list case receivable'],
      [null, 'SYN list provider receivable'],
    ])
      await sql(
        `INSERT INTO finance.receivable (id, agency_id, provider_ref_id, case_id, source, reason, note,
           original_cents, balance_cents, status, workflow_version, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, gen_random_uuid(), $2, 'manual', 'duplicate', $3, 1000, 1000,
           'open', 1, $4, $4)`,
        [t.agencyId, caseId, note, t.users['finA']!.id],
      );
  });

  afterAll(async () => {
    await t?.close();
  });

  it("a finance list hides another team's case rows, and restricted case rows", async () => {
    const both = ['SYN list case receivable', 'SYN list provider receivable'];
    // Product default (agency scope): both finance workers see every row.
    expect(await receivables('finA')).toEqual(both);
    expect(await receivables('finB')).toEqual(both);
    await unitScope('finworker', ['finance.payment.read']);
    expect(await receivables('finA')).toEqual(both);
    // Team B's finance worker keeps the row without a case only.
    expect(await receivables('finB')).toEqual(['SYN list provider receivable']);
    await restrict(true);
    expect(await receivables('finA')).toEqual(['SYN list provider receivable']);
    await restrict(false);
    expect(await receivables('finA')).toEqual(both);
  });

  it("an ICWA read of a child is refused for another team's case", async () => {
    expect(await icwa('caseworker')).toBe('200');
    expect(await icwa('supervisor')).toBe('200');
    expect(await icwa('otherWorker')).toBe('403 This case is not assigned to you.');
    expect(await icwa('managerA')).toBe('200');
    expect(await icwa('managerB')).toBe('200');
    await unitScope('manager', ['casework.case.approve', 'casework.case.assign']);
    expect(await icwa('managerA')).toBe('200');
    expect(await icwa('managerB')).toBe('403 This case is not assigned to you.');
    for (const path of ['transfers', 'disclosures', 'early-notices'])
      await api()
        .get(`/api/v1/icwa/children/${s['child']}/${path}`)
        .set(await as('managerB'))
        .expect(403);
    await restrict(true);
    expect(await icwa('managerA')).toBe('403 This case is restricted.');
    expect(await icwa('caseworker')).toBe('200');
    await restrict(false);
  });

  it('an IV-E determination is refused to an out-of-scope supervisor', async () => {
    const queue = async (user: string) =>
      (
        await api()
          .get('/api/v1/eligibility/determinations?scope=to-be-assigned')
          .set(await as(user))
          .expect(200)
      ).body.map((r: { id: string }) => r.id);
    // Product default (agency scope): both IV-E supervisors see and open it.
    expect(await queue('ivesupA')).toEqual([s['ive']]);
    expect(await queue('ivesupB')).toEqual([s['ive']]);
    expect(await ive('ivesupB')).toBe('200');
    await unitScope('ivesup', ['eligibility.ive.assign', 'eligibility.ive.approve']);
    expect(await queue('ivesupA')).toEqual([s['ive']]);
    expect(await queue('ivesupB')).toEqual([]);
    expect(await ive('ivesupB')).toBe('403 This determination is not assigned to you.');
    const assign = await api()
      .post(`/api/v1/eligibility/determinations/${s['ive']}/transitions/assign`)
      .set(await as('ivesupB'))
      .send({ specialistId: t.users['ivesupB']!.id })
      .expect(403);
    expect(assign.body.message).toBe('This determination is not assigned to you.');
    expect(await ive('ivesupA')).toBe('200');
    await restrict(true);
    expect(await ive('ivesupA')).toBe('403 This case is restricted.');
    await restrict(false);
  });

  it('a sealed case drops out of the lists and closes ICWA and IV-E reads and ICWA writes', async () => {
    await sql('UPDATE casework.service_case SET sealed_at = now() WHERE id = $1', [s['case']]);
    expect(await receivables('finA')).toEqual(['SYN list provider receivable']);
    expect(await icwa('caseworker')).toBe('403 This case is sealed.');
    expect(await ive('ivesupA')).toBe('403 This case is sealed.');
    const inquiry = await api()
      .post(`/api/v1/icwa/children/${s['child']}/inquiries`)
      .set(await as('caseworker'))
      .send({ askedOn: new Date().toISOString().slice(0, 10), respondent: 'parent', response: 'no' })
      .expect(403);
    expect(inquiry.body.message).toBe('This case is sealed.');
  });

  // Increment 141: a child on an investigation only (no service case yet) follows the report and
  // investigation read rule: the assigned worker reads; another worker reads only while the report
  // is not restricted.
  it('ICWA for a child on an investigation only follows the report and investigation rule', async () => {
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id, 'Icwafield');
    const read = async (user: string) => {
      const res = await api()
        .get(`/api/v1/icwa/children/${opened.child}`)
        .set(await as(user));
      return res.status === 200 ? '200' : `${res.status} ${res.body.message as string}`;
    };
    expect(await read('caseworker')).toBe('200');
    expect(await read('otherWorker')).toBe('200');
    await sql('UPDATE intake.report SET restricted = true WHERE investigation_id = $1', [
      opened.investigationId,
    ]);
    expect(await read('caseworker')).toBe('200');
    expect(await read('otherWorker')).toBe("403 You may not read this child's records.");
  });
});
