import { CASELOAD_STANDARDS, ROLE_GRANTS, WORKLOAD_WEIGHTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { draftNeglectReport, screenedInNeglectReport } from './removal-flow.js';
import { setHomeUnit, startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 165: the supervisor workload view. Two counties with a team each; in team A an intake
 * worker with a draft report and a caseworker with a CPS-IR case, a service case and a placement (the
 * last two written directly: the removal flow is not under test), one overdue and one due-soon timer.
 * The other team's caseworker carries nothing. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const HOUR = 3_600_000;
const ADMIN: [string, string][] = [...ADMIN_GRANTS, ['platform.org-unit.manage', 'use']];

interface WorkerRow {
  userId: string;
  counts: Record<string, number>;
  bySubKind: Record<string, Record<string, number>>;
  openItems: number;
  overdue: number;
  dueSoon: number;
  score: number;
  standard: number | null;
  percentOfStandard: number | null;
  status: string;
  statusLabel: string;
}

describe.skipIf(!url)('Supervisor workload view (increment 165)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const id = (u: string) => t.users[u]!.id;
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
  const workload = async (who: string, query = '') =>
    (
      await api()
        .get(`/api/v1/work/workload${query}`)
        .set(await as(who))
        .expect(200)
    ).body as { unitId: string | null; units: { id: string }[]; workers: WorkerRow[] };
  const rowOf = (view: { workers: WorkerRow[] }, user: string) =>
    view.workers.find((w) => w.userId === id(user));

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
        admin2: ['admin'],
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    const state = await unit('SYN State', 'state', null);
    const countyA = await unit('SYN County A', 'county', state);
    const countyB = await unit('SYN County B', 'county', state);
    s['teamA'] = await unit('SYN Team A', 'unit', countyA);
    s['teamB'] = await unit('SYN Team B', 'unit', countyB);
    for (const [user, team] of [
      ['intakeWorker', 'teamA'],
      ['supervisor', 'teamA'],
      ['caseworker', 'teamA'],
      ['otherWorker', 'teamB'],
    ] as const)
      await setHomeUnit(api, await as('admin'), id(user), s[team]!);

    const opened = await screenedInNeglectReport(api, as, id('caseworker'));
    s['investigation'] = opened.investigationId;
    // A second report the intake worker is still drafting.
    await draftNeglectReport(api, as, 'Workloadfield');

    // A service case with an approved, open placement, carried by the caseworker.
    const by = id('supervisor');
    const [sc] = await sql<{ id: string }>(
      `INSERT INTO casework.service_case (id, agency_id, case_number, status, workflow_key, workflow_version,
         program_area, family_worker_id, supervisor_id, opened_at, org_unit_id, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SVC-SYN-165', 'open', 'casework.service-case', 1, 'in-home', $2, $3,
         now(), $4, $3, $3) RETURNING id`,
      [t.agencyId, id('caseworker'), by, s['teamA']],
    );
    s['case'] = sc!.id;
    const [ep] = await sql<{ id: string }>(
      `INSERT INTO casework.removal_episode (id, agency_id, case_id, child_person_id, episode_no, status,
         workflow_version, removed_at, manner, reasons, caretaker_structure, legal_custody, circumstances,
         created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, 1, 'in-care', 1, now(), 'court-ordered', '{neglect}',
         'single-female', 'agency', 'SYN: removal for the workload test.', $4, $4) RETURNING id`,
      [t.agencyId, s['case'], opened.child, by],
    );
    await sql(
      `INSERT INTO casework.placement (id, agency_id, case_id, episode_id, provider_ref_id, setting, start_at,
         status, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, gen_random_uuid(), 'foster-family', now(), 'approved', $4, $4)`,
      [t.agencyId, s['case'], ep!.id, by],
    );
    // The CPS case's own timers are due later; one overdue and one due-soon synthetic timer.
    for (const [key, label, offset] of [
      ['syn-overdue', 'SYN overdue contact', -2 * HOUR],
      ['syn-soon', 'SYN contact due soon', 30 * HOUR],
    ] as const)
      await sql(
        `INSERT INTO workflow.timer (id, agency_id, record_type, record_id, key, label, due_at, owner_user_id,
           created_by, updated_by)
         VALUES (gen_random_uuid(), $1, 'casework.service-case', $2, $3, $4, $5, $6, $7, $7)`,
        [t.agencyId, s['case'], key, label, new Date(Date.now() + offset), id('caseworker'), by],
      );
  });

  afterAll(async () => {
    await t?.close();
  });

  it("counts the supervisor's team: open work by kind and response, overdue and due soon", async () => {
    const view = await workload('supervisor');
    expect(view.unitId).toBe(s['teamA']);
    expect(rowOf(view, 'otherWorker')).toBeUndefined();
    const intake = rowOf(view, 'intakeWorker')!;
    expect(intake.counts).toEqual({ intake: 1 });
    expect(intake.bySubKind['intake']).toEqual({ cps: 1 });
    const cw = rowOf(view, 'caseworker')!;
    expect(cw.counts).toEqual({ investigation: 1, 'service-case': 1, placement: 1 });
    expect(cw.bySubKind['investigation']).toEqual({ ir: 1 });
    expect(cw.openItems).toBe(3);
    expect(cw.overdue).toBe(1);
    expect(cw.dueSoon).toBeGreaterThanOrEqual(1);
    // Product defaults (Q80): every item weighs 1 and no standard is set.
    expect(cw).toMatchObject({
      score: 3,
      standard: null,
      status: 'no-standard',
      statusLabel: 'No standard set',
    });
  });

  it('agency scope (the product default) opens another team', async () => {
    const view = await workload('supervisor', `?unit=${s['teamB']}`);
    expect(rowOf(view, 'otherWorker')).toMatchObject({ openItems: 0, score: 0 });
    expect(rowOf(view, 'caseworker')).toBeUndefined();
  });

  it('weights and the caseload standard come from configuration', async () => {
    await overrideRule(api, as, ['admin', 'admin2'], {
      key: 'work.workload-weights',
      payload: {
        ...WORKLOAD_WEIGHTS,
        version: 2,
        rules: [
          { id: 'ir', when: [{ eq: 'investigation' }, { eq: 'ir' }], then: { weight: 3 } },
          { id: 'placement', when: [{ eq: 'placement' }, { any: true }], then: { weight: 0.5 } },
          ...WORKLOAD_WEIGHTS.rules,
        ],
      },
    });
    await overrideRule(api, as, ['admin', 'admin2'], {
      key: 'work.caseload-standards',
      payload: {
        ...CASELOAD_STANDARDS,
        version: 2,
        rules: [
          { id: 'cw', when: [{ eq: 'caseworker' }], then: { standard: 4 } },
          ...CASELOAD_STANDARDS.rules,
        ],
      },
    });
    const cw = rowOf(await workload('supervisor'), 'caseworker')!;
    // 3 (CPS-IR) + 1 (service case) + 0.5 (placement) against 4.
    expect(cw).toMatchObject({ score: 4.5, standard: 4, percentOfStandard: 113, status: 'over' });
    expect(cw.statusLabel).toBe('Over standard');
    const intake = rowOf(await workload('supervisor'), 'intakeWorker')!;
    expect(intake).toMatchObject({ score: 1, standard: null, status: 'no-standard' });
  });

  it('drills down to the items, their weights and due dates', async () => {
    const res = await api()
      .get(`/api/v1/work/workload/${id('caseworker')}`)
      .set(await as('supervisor'))
      .expect(200);
    const items = res.body.items as {
      kind: string;
      recordId: string;
      weight: number;
      move: string | null;
      overdue: number;
    }[];
    expect(items.map((i) => i.kind).sort()).toEqual(['investigation', 'placement', 'service-case']);
    expect(items.find((i) => i.kind === 'investigation')).toMatchObject({
      recordId: s['investigation'],
      weight: 3,
      move: 'reassign-investigation',
    });
    expect(items.find((i) => i.kind === 'service-case')).toMatchObject({
      overdue: 1,
      move: 'reassign-service',
    });
    expect(items.find((i) => i.kind === 'placement')).toMatchObject({ weight: 0.5, move: null });
    const due = res.body.due as { label: string; state: string; number: string | null }[];
    expect(due.find((d) => d.label === 'SYN overdue contact')).toMatchObject({
      state: 'overdue',
      number: 'SVC-SYN-165',
    });
    expect(due.find((d) => d.label === 'SYN contact due soon')?.state).toBe('due-soon');
  });

  it("unit scope refuses another team and another team's worker", async () => {
    await sql(
      `UPDATE authz.role_permission rp SET scope = 'unit'
         FROM authz.role r WHERE r.id = rp.role_id AND r.key = 'casesup'
          AND rp.permission_key = 'workflow.workload.read'`,
    );
    const view = await workload('supervisor');
    expect(view.units.map((u) => u.id)).toEqual([s['teamA']]);
    expect(rowOf(view, 'caseworker')).toBeTruthy();
    const team = await api()
      .get(`/api/v1/work/workload?unit=${s['teamB']}`)
      .set(await as('supervisor'))
      .expect(403);
    expect(team.body.message).toBe('This team is outside your area.');
    await api()
      .get(`/api/v1/work/workload/${id('otherWorker')}`)
      .set(await as('supervisor'))
      .expect(403);
    await api()
      .get(`/api/v1/work/workload/${id('caseworker')}`)
      .set(await as('supervisor'))
      .expect(200);
  });

  it('a caseworker has no workload view', async () => {
    await api()
      .get('/api/v1/work/workload')
      .set(await as('caseworker'))
      .expect(403);
  });
});
