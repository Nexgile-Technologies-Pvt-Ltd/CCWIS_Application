import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 28 (Minn. Stat. 260C.212 subd. 1; decision Q20-2): the out-of-home placement plan is
 * due 30 days after the removal; it is written as the configured form, signed (or the reason not
 * recorded) and completed, which stops the timer; the court's approval date follows. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Out-of-home placement plan', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const approve = async (kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
  };
  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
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
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(201);
    await approve('investigation.case-request');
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

  const DAY = 86_400_000;
  const caseView = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const plans = async () =>
    (
      await api()
        .get(`/api/v1/casework/removals/${s['removal']}/placement-plans`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const answers = {
    placementDescription: 'SYN: licensed foster home ten minutes from the parents.',
    reasons: 'SYN: the child was left alone for two days.',
    parentServices: 'SYN: parenting classes and stable housing.',
    childServices: 'SYN: counselling and a pediatric check-up.',
    visitation: 'SYN: weekly supervised visits with the mother and the brother.',
    education: 'SYN: stays at the same elementary school.',
    health: 'SYN: annual physical; dental within 60 days.',
    parentsInvolved: true,
  };
  const fill = async (planId: string, version: number) => {
    const form = await api()
      .put(`/api/v1/casework/placement-plans/${planId}/form`)
      .set(await as('caseworker'))
      .set('If-Match', String(version))
      .send({ answers })
      .expect(200);
    await api()
      .put(`/api/v1/casework/placement-plans/${planId}/signatures`)
      .set(await as('caseworker'))
      .set('If-Match', String(form.body.version))
      .send({
        signatures: [
          { role: 'parent', name: 'SYN Parent', signedOn: today() },
          { role: 'agency', name: 'SYN Case Worker', signedOn: today() },
        ],
      })
      .expect(200);
  };

  it('an approved removal makes the plan due 30 days later', async () => {
    const removedAt = new Date(Date.now() - 24 * 3_600_000).toISOString();
    s['removal'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          removedAt,
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the child was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id as string;
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    await approve('casework.removal');
    const timer = (await caseView()).timers.find((x: { label: string }) =>
      x.label.startsWith('Out-of-home placement plan due'),
    );
    expect(new Date(timer.dueAt).getTime() - new Date(removedAt).getTime()).toBe(30 * DAY);
  });

  it('the plan needs the form and the required signatures; completing it stops the timer', async () => {
    const { id, version } = (
      await api()
        .post(`/api/v1/casework/removals/${s['removal']}/placement-plans`)
        .set(await as('caseworker'))
        .expect(201)
    ).body as { id: string; version: number };
    s['plan1'] = id;
    const complete = async (status: number) =>
      api()
        .post(`/api/v1/casework/placement-plans/${id}/transitions/complete`)
        .set(await as('caseworker'))
        .expect(status);
    await complete(422);
    await api()
      .put(`/api/v1/casework/placement-plans/${id}/signatures`)
      .set(await as('caseworker'))
      .set('If-Match', String(version))
      .send({ signatures: [{ role: 'parent', name: 'SYN Parent' }] })
      .expect(422);
    await fill(id, version);
    let [plan] = await plans();
    expect(plan.checks.every((c: { met: boolean }) => c.met)).toBe(true);
    await complete(201);
    [plan] = await plans();
    expect(plan).toMatchObject({ status: 'completed', completedOn: today() });
    expect(plan.signatures).toHaveLength(2);
    const labels = (await caseView()).timers.map((x: { label: string }) => x.label);
    expect(labels.some((l: string) => l.startsWith('Out-of-home placement plan due'))).toBe(false);
    const court = async (status: number, version: number) =>
      api()
        .put(`/api/v1/casework/placement-plans/${id}/court-approval`)
        .set(await as('caseworker'))
        .set('If-Match', String(version))
        .send({ approvedOn: today() })
        .expect(status);
    // Increment 132 (F4 phase 1): a stale version is refused with 409.
    expect((await court(409, plan.version - 1)).body.code).toBe('VERSION_CONFLICT');
    expect((await court(200, plan.version)).body.version).toBe(plan.version + 1);
    expect((await plans())[0].courtApprovedOn).toBe(today());
  });

  it('a new version replaces the completed one', async () => {
    const { id, version } = (
      await api()
        .post(`/api/v1/casework/removals/${s['removal']}/placement-plans`)
        .set(await as('caseworker'))
        .expect(201)
    ).body as { id: string; version: number };
    await fill(id, version);
    await api()
      .post(`/api/v1/casework/placement-plans/${id}/transitions/complete`)
      .set(await as('caseworker'))
      .expect(201);
    expect(
      (await plans()).map((p: { versionNo: number; status: string }) => [p.versionNo, p.status]),
    ).toEqual([
      [2, 'completed'],
      [1, 'superseded'],
    ]);
  });
});
